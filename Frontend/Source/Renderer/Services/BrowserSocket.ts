import type { ISocket } from './ISocket'

export class BrowserSocket implements ISocket {
  public onopen: (() => void) | null = null
  public onclose: (() => void) | null = null
  public onerror: (() => void) | null = null
  public onmessage: ((event: { data: unknown }) => void) | null = null
  private readonly socket: WebSocket

  public constructor(url: string) {
    this.socket = new WebSocket(url)
    this.socket.binaryType = 'arraybuffer'
    this.socket.onopen = () => {
      this.onopen?.()
    }
    this.socket.onclose = () => {
      this.onclose?.()
    }
    this.socket.onerror = () => {
      this.onerror?.()
    }
    this.socket.onmessage = (event: MessageEvent<unknown>) => {
      this.onmessage?.({ data: event.data })
    }
  }

  public send(data: string): void {
    this.socket.send(data)
  }

  public close(): void {
    this.socket.close()
  }
}
