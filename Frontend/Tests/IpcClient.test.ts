import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { reactive } from 'vue'
import { IpcRequestError } from '../Source/Renderer/Services/IIpcClient'
import { IpcClient } from '../Source/Renderer/Services/IpcClient'
import type { ISocket } from '../Source/Renderer/Services/ISocket'

class FakeSocket implements ISocket {
  public onopen: (() => void) | null = null
  public onclose: (() => void) | null = null
  public onerror: (() => void) | null = null
  public onmessage: ((event: { data: unknown }) => void) | null = null
  public readonly sent: string[] = []

  public send(data: string): void {
    this.sent.push(data)
  }

  public close(): void {
    this.onclose?.()
  }

  public receive(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
}

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

describe('IpcClient', () => {
  let sockets: FakeSocket[]
  let client: IpcClient

  beforeEach(() => {
    sockets = []
    client = new IpcClient(
      () => Promise.resolve('ws://test'),
      () => {
        const socket = new FakeSocket()
        sockets.push(socket)
        return socket
      },
      { requestTimeoutMs: 50, reconnectInitialDelayMs: 10, reconnectMaxDelayMs: 20 }
    )
  })

  afterEach(() => {
    client.disconnect()
  })

  const connectClient = async (): Promise<FakeSocket> => {
    client.connect()
    await wait(0)
    const socket = sockets[sockets.length - 1]
    if (socket === undefined) {
      throw new Error('no socket created')
    }
    socket.onopen?.()
    return socket
  }

  test('retries at once instead of waiting for the backoff', async () => {
    const slow = new IpcClient(
      () => Promise.resolve('ws://test'),
      () => {
        const socket = new FakeSocket()
        sockets.push(socket)
        return socket
      },
      { requestTimeoutMs: 50, reconnectInitialDelayMs: 5000, reconnectMaxDelayMs: 5000 }
    )
    slow.connect()
    await wait(0)
    sockets[0]?.close()
    expect(slow.state).toBe('Connecting')
    expect(sockets).toHaveLength(1)
    slow.retryNow()
    await wait(0)
    expect(sockets).toHaveLength(2)
    sockets[1]?.onopen?.()
    expect(slow.state).toBe('Connected')
    slow.disconnect()
  })

  test('ignores a retry request when nothing is waiting', async () => {
    client.retryNow()
    await wait(0)
    expect(sockets).toHaveLength(0)
    const socket = await connectClient()
    client.retryNow()
    await wait(0)
    expect(sockets).toHaveLength(1)
    expect(client.state).toBe('Connected')
    socket.close()
  })

  test('resolves a request with the matching response payload', async () => {
    const socket = await connectClient()
    const pending = client.request('System.Ping', {})
    const sent = JSON.parse(socket.sent[0] ?? '{}') as { id: string; command: string }
    expect(sent.command).toBe('System.Ping')
    socket.receive({
      version: 1,
      id: sent.id,
      type: 'response',
      ok: true,
      payload: { serverTimeMs: 7 }
    })
    expect(await pending).toEqual({ serverTimeMs: 7 })
  })

  test('rejects a request with the backend error code', async () => {
    const socket = await connectClient()
    const pending = client.request('Scene.Remove', { name: 'x' })
    const sent = JSON.parse(socket.sent[0] ?? '{}') as { id: string }
    socket.receive({
      version: 1,
      id: sent.id,
      type: 'response',
      ok: false,
      error: { code: 'NotFound', message: 'missing' }
    })
    const error = await pending.catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(IpcRequestError)
    expect((error as IpcRequestError).code).toBe('NotFound')
  })

  test('rejects with Timeout when no response arrives', async () => {
    await connectClient()
    const error = await client.request('System.Ping', {}).catch((reason: unknown) => reason)
    expect((error as IpcRequestError).code).toBe('Timeout')
  })

  test('rejects immediately while disconnected', async () => {
    const error = await client.request('System.Ping', {}).catch((reason: unknown) => reason)
    expect((error as IpcRequestError).code).toBe('Disconnected')
  })

  test('delivers events to subscribers', async () => {
    const socket = await connectClient()
    const received: string[] = []
    client.onEvent('Stream.StateChanged', (payload) => received.push(payload.state))
    socket.receive({
      version: 1,
      type: 'event',
      event: 'Stream.StateChanged',
      payload: { state: 'Live', reason: '' }
    })
    expect(received).toEqual(['Live'])
  })

  test('reconnects automatically after the socket closes', async () => {
    const socket = await connectClient()
    expect(client.state).toBe('Connected')
    socket.close()
    expect(client.state).toBe('Connecting')
    await wait(40)
    expect(sockets.length).toBe(2)
    sockets[1]?.onopen?.()
    expect(client.state).toBe('Connected')
  })

  test('fails pending requests when the connection drops', async () => {
    const socket = await connectClient()
    const pending = client.request('System.Ping', {}).catch((reason: unknown) => reason)
    socket.close()
    expect(((await pending) as IpcRequestError).code).toBe('Disconnected')
  })
})

describe('IpcClient behind a reactive proxy', () => {
  test('still reconnects after the first connection attempt fails', async () => {
    const sockets: FakeSocket[] = []
    const client = reactive(
      new IpcClient(
        () => Promise.resolve('ws://test'),
        () => {
          const socket = new FakeSocket()
          sockets.push(socket)
          return socket
        },
        { requestTimeoutMs: 50, reconnectInitialDelayMs: 10, reconnectMaxDelayMs: 20 }
      )
    )
    client.connect()
    await wait(0)
    sockets[0]?.onerror?.()
    await wait(60)
    expect(sockets.length).toBeGreaterThan(1)
    sockets[sockets.length - 1]?.onopen?.()
    expect(client.state).toBe('Connected')
  })
})
