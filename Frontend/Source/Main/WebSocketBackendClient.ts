import { ProtocolVersion } from '@Protocol/ProtocolTypes'
import type { CommandName } from '@Protocol/ProtocolTypes'
import type { IBackendClient } from './IBackendClient'

export class WebSocketBackendClient implements IBackendClient {
  public ping(url: string, timeoutMs: number): Promise<boolean> {
    return this.exchange(url, 'System.Ping', timeoutMs)
  }

  public requestShutdown(url: string, timeoutMs: number): Promise<boolean> {
    return this.exchange(url, 'System.Shutdown', timeoutMs)
  }

  private exchange(url: string, command: CommandName, timeoutMs: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const requestId = crypto.randomUUID()
      let socket: WebSocket
      try {
        socket = new WebSocket(url)
      } catch {
        resolve(false)
        return
      }
      const finish = (succeeded: boolean): void => {
        clearTimeout(timer)
        socket.onclose = null
        socket.onerror = null
        socket.onmessage = null
        socket.close()
        resolve(succeeded)
      }
      const timer = setTimeout(() => {
        finish(false)
      }, timeoutMs)
      socket.onopen = (): void => {
        socket.send(
          JSON.stringify({
            version: ProtocolVersion,
            id: requestId,
            type: 'request',
            command,
            payload: {}
          })
        )
      }
      socket.onmessage = (event: MessageEvent<unknown>): void => {
        if (typeof event.data !== 'string') {
          return
        }
        const parsed: unknown = JSON.parse(event.data)
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          'id' in parsed &&
          parsed.id === requestId
        ) {
          finish('ok' in parsed && parsed.ok === true)
        }
      }
      socket.onerror = (): void => {
        finish(false)
      }
      socket.onclose = (): void => {
        finish(false)
      }
    })
  }
}
