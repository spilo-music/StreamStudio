import { beforeEach, describe, expect, test } from 'bun:test'
import { parseAvcCodec, toAvcSample } from '../Source/Renderer/Services/AvcCodec'
import { FrameClient } from '../Source/Renderer/Services/FrameClient'
import type { IVideoDecoder, PreviewFrameData } from '../Source/Renderer/Services/IFrameClient'
import type { ISocket } from '../Source/Renderer/Services/ISocket'

class FakeSocket implements ISocket {
  public onopen: (() => void) | null = null
  public onclose: (() => void) | null = null
  public onerror: (() => void) | null = null
  public onmessage: ((event: { data: unknown }) => void) | null = null

  public send(): void {
    return
  }

  public close(): void {
    this.onclose?.()
  }

  public receive(data: unknown): void {
    this.onmessage?.({ data })
  }
}

interface DecodeCall {
  length: number
  keyframe: boolean
  timestamp: number
}

class FakeDecoder implements IVideoDecoder {
  public readonly calls: DecodeCall[] = []
  public resets = 0
  public closed = false

  public constructor(public readonly onFrame: (frame: PreviewFrameData) => void) {}

  public decode(data: Uint8Array, keyframe: boolean, timestampUs: number): void {
    this.calls.push({ length: data.length, keyframe, timestamp: timestampUs })
  }

  public reset(): void {
    this.resets += 1
  }

  public close(): void {
    this.closed = true
  }
}

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

const rawFrame = (width: number, height: number, firstPixel: number): ArrayBuffer => {
  const buffer = new ArrayBuffer(9 + width * height * 4)
  const view = new DataView(buffer)
  view.setUint8(0, 1)
  view.setUint32(1, width, true)
  view.setUint32(5, height, true)
  new Uint8Array(buffer)[9] = firstPixel
  return buffer
}

const encodedPacket = (payload: number[], keyframe: boolean, timestamp: number): ArrayBuffer => {
  const buffer = new ArrayBuffer(10 + payload.length)
  const view = new DataView(buffer)
  view.setUint8(0, 3)
  view.setUint8(1, keyframe ? 1 : 0)
  view.setBigUint64(2, BigInt(timestamp), true)
  new Uint8Array(buffer).set(payload, 10)
  return buffer
}

describe('FrameClient', () => {
  let sockets: FakeSocket[]
  let decoders: FakeDecoder[]
  let client: FrameClient

  beforeEach(() => {
    sockets = []
    decoders = []
    client = new FrameClient(
      () => Promise.resolve('ws://frames'),
      () => {
        const socket = new FakeSocket()
        sockets.push(socket)
        return socket
      },
      (onFrame) => {
        const decoder = new FakeDecoder(onFrame)
        decoders.push(decoder)
        return decoder
      },
      { reconnectInitialDelayMs: 10, reconnectMaxDelayMs: 20 }
    )
  })

  const connectClient = async (): Promise<FakeSocket> => {
    client.connect()
    await wait(0)
    const socket = sockets[sockets.length - 1]
    if (socket === undefined) {
      throw new Error('socket was not created')
    }
    socket.onopen?.()
    return socket
  }

  test('decodes raw frames', async () => {
    const socket = await connectClient()
    const frames: Array<{ kind: string; width: number; height: number; first: number }> = []
    client.onFrame((frame) => {
      if (frame.kind === 'raw') {
        frames.push({
          kind: frame.kind,
          width: frame.width,
          height: frame.height,
          first: frame.pixels[0] ?? -1
        })
      }
    })
    socket.receive(rawFrame(2, 3, 200))
    expect(frames).toEqual([{ kind: 'raw', width: 2, height: 3, first: 200 }])
  })

  test('hands encoded packets to the video decoder with flags and timestamp', async () => {
    const socket = await connectClient()
    socket.receive(encodedPacket([0, 0, 1, 0x67], true, 1500))
    socket.receive(encodedPacket([1, 2, 3], false, 1600))
    expect(decoders.length).toBe(1)
    expect(decoders[0]?.calls).toEqual([
      { length: 4, keyframe: true, timestamp: 1500 },
      { length: 3, keyframe: false, timestamp: 1600 }
    ])
  })

  test('forwards decoded video frames to subscribers', async () => {
    const socket = await connectClient()
    const kinds: string[] = []
    client.onFrame((frame) => kinds.push(frame.kind))
    socket.receive(encodedPacket([9], true, 1))
    decoders[0]?.onFrame({ kind: 'video', width: 1920, height: 1080, frame: {} as VideoFrame })
    expect(kinds).toEqual(['video'])
  })

  test('ignores truncated, unknown and text messages', async () => {
    const socket = await connectClient()
    let count = 0
    client.onFrame(() => {
      count += 1
    })
    socket.receive(new ArrayBuffer(0))
    socket.receive(new ArrayBuffer(4))
    const truncated = new ArrayBuffer(13)
    const view = new DataView(truncated)
    view.setUint8(0, 1)
    view.setUint32(1, 4, true)
    view.setUint32(5, 4, true)
    socket.receive(truncated)
    const unknown = new ArrayBuffer(16)
    new Uint8Array(unknown)[0] = 9
    socket.receive(unknown)
    socket.receive(encodedPacket([], true, 0))
    socket.receive('{"type":"event"}')
    expect(count).toBe(0)
    expect(decoders.length).toBe(0)
  })

  test('stops delivering after unsubscribing', async () => {
    const socket = await connectClient()
    let count = 0
    const unsubscribe = client.onFrame(() => {
      count += 1
    })
    socket.receive(rawFrame(1, 1, 1))
    unsubscribe()
    socket.receive(rawFrame(1, 1, 1))
    expect(count).toBe(1)
  })

  test('resets the decoder when the socket closes and reconnects', async () => {
    const first = await connectClient()
    first.receive(encodedPacket([9], true, 1))
    first.onclose?.()
    expect(decoders[0]?.resets).toBeGreaterThan(0)
    await wait(40)
    expect(sockets.length).toBeGreaterThan(1)
  })

  test('closes the decoder and stops reconnecting after disconnect', async () => {
    const socket = await connectClient()
    socket.receive(encodedPacket([9], true, 1))
    client.disconnect()
    await wait(40)
    expect(decoders[0]?.closed).toBe(true)
    expect(sockets.length).toBe(1)
  })
})

describe('parseAvcCodec', () => {
  test('reads the profile, constraints and level from the SPS', () => {
    const keyframe = new Uint8Array([
      0, 0, 0, 1, 0x67, 0x4d, 0x40, 0x2a, 0xe9, 0, 0, 0, 1, 0x68, 0xee
    ])
    expect(parseAvcCodec(keyframe)).toBe('avc1.4d402a')
  })

  test('works with three byte start codes and high profile', () => {
    expect(parseAvcCodec(new Uint8Array([0, 0, 1, 0x67, 0x64, 0x00, 0x1f, 0xac]))).toBe(
      'avc1.64001f'
    )
  })

  test('falls back to a main profile codec when no SPS is present', () => {
    expect(parseAvcCodec(new Uint8Array([0, 0, 0, 1, 0x65, 1, 2, 3, 4, 5, 6, 7]))).toBe(
      'avc1.4d401f'
    )
  })
})

describe('toAvcSample', () => {
  const stream = new Uint8Array([
    0, 0, 0, 1, 0x67, 0x4d, 0x40, 0x2a, 0xe9, 0, 0, 0, 1, 0x68, 0xee, 0x3c, 0, 0, 0, 1, 0x65, 1, 2,
    3
  ])

  test('builds an avcC description from the parameter sets', () => {
    const sample = toAvcSample(stream)
    expect(Array.from(sample.description ?? [])).toEqual([
      1, 0x4d, 0x40, 0x2a, 0xff, 0xe1, 0, 5, 0x67, 0x4d, 0x40, 0x2a, 0xe9, 1, 0, 3, 0x68, 0xee, 0x3c
    ])
  })

  test('converts picture data to length prefixed units and drops parameter sets', () => {
    expect(Array.from(toAvcSample(stream).data)).toEqual([0, 0, 0, 4, 0x65, 1, 2, 3])
  })

  test('has no description for delta packets', () => {
    const sample = toAvcSample(new Uint8Array([0, 0, 1, 0x41, 9, 9]))
    expect(sample.description).toBeNull()
    expect(Array.from(sample.data)).toEqual([0, 0, 0, 3, 0x41, 9, 9])
  })
})
