import type {
  IFrameClient,
  IVideoDecoder,
  PreviewFrameData,
  Unsubscribe,
  VideoDecoderFactory
} from './IFrameClient'
import type { ISocket, SocketFactory } from './ISocket'

export interface FrameClientOptions {
  reconnectInitialDelayMs: number
  reconnectMaxDelayMs: number
}

const RawKind = 1
const EncodedKind = 3
const SignalKind = 4
const SignalBytes = 10
const RawHeaderBytes = 9
const EncodedHeaderBytes = 10

export class FrameClient implements IFrameClient {
  private socket: ISocket | null = null
  private generation = 0
  private wanted = false
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private decoder: IVideoDecoder | null = null
  private readonly handlers = new Set<(frame: PreviewFrameData) => void>()

  public constructor(
    private readonly resolveUrl: () => Promise<string>,
    private readonly createSocket: SocketFactory,
    private readonly createDecoder: VideoDecoderFactory,
    private readonly options: FrameClientOptions
  ) {}

  public connect(): void {
    if (this.wanted) {
      return
    }
    this.wanted = true
    void this.open()
  }

  public disconnect(): void {
    this.wanted = false
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.generation += 1
    const socket = this.socket
    this.socket = null
    socket?.close()
    this.decoder?.close()
    this.decoder = null
  }

  public onFrame(handler: (frame: PreviewFrameData) => void): Unsubscribe {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  private async open(): Promise<void> {
    let url: string
    try {
      url = await this.resolveUrl()
    } catch {
      this.scheduleReconnect()
      return
    }
    if (!this.wanted) {
      return
    }
    const socket = this.createSocket(url)
    const generation = ++this.generation
    this.socket = socket
    socket.onopen = () => {
      this.reconnectAttempt = 0
      this.decoder?.reset()
    }
    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.handleMessage(event.data)
      }
    }
    socket.onerror = () => {
      socket.close()
    }
    socket.onclose = () => {
      if (this.generation !== generation) {
        return
      }
      this.socket = null
      this.decoder?.reset()
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect(): void {
    if (!this.wanted) {
      return
    }
    const delay = Math.min(
      this.options.reconnectInitialDelayMs * 2 ** this.reconnectAttempt,
      this.options.reconnectMaxDelayMs
    )
    this.reconnectAttempt += 1
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      void this.open()
    }, delay)
  }

  private emit(frame: PreviewFrameData): void {
    for (const handler of this.handlers) {
      handler(frame)
    }
  }

  private handleMessage(buffer: ArrayBuffer): void {
    if (buffer.byteLength < 1) {
      return
    }
    const kind = new Uint8Array(buffer, 0, 1)[0]
    if (kind === RawKind) {
      this.handleRaw(buffer)
    } else if (kind === EncodedKind) {
      this.handleEncoded(buffer)
    } else if (kind === SignalKind && buffer.byteLength >= SignalBytes) {
      this.emit({ kind: 'signal', index: new Uint8Array(buffer, 1, 1)[0] ?? 0 })
    }
  }

  private handleRaw(buffer: ArrayBuffer): void {
    if (buffer.byteLength < RawHeaderBytes) {
      return
    }
    const view = new DataView(buffer)
    const width = view.getUint32(1, true)
    const height = view.getUint32(5, true)
    if (width === 0 || height === 0 || buffer.byteLength < RawHeaderBytes + width * height * 4) {
      return
    }
    this.emit({
      kind: 'raw',
      width,
      height,
      pixels: new Uint8ClampedArray(buffer, RawHeaderBytes, width * height * 4)
    })
  }

  private handleEncoded(buffer: ArrayBuffer): void {
    if (buffer.byteLength <= EncodedHeaderBytes) {
      return
    }
    const view = new DataView(buffer)
    const keyframe = (view.getUint8(1) & 1) === 1
    const timestamp = Number(view.getBigUint64(2, true))
    this.decoder ??= this.createDecoder((frame) => {
      this.emit(frame)
    })
    this.decoder.decode(
      new Uint8Array(buffer, EncodedHeaderBytes, buffer.byteLength - EncodedHeaderBytes),
      keyframe,
      timestamp
    )
  }
}
