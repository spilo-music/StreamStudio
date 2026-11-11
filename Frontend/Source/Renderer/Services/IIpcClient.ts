import type {
  CommandMap,
  CommandName,
  EventMap,
  EventName,
  ErrorCode
} from '@Protocol/ProtocolTypes'

export type ConnectionState = 'Disconnected' | 'Connecting' | 'Connected'

export type IpcFailureCode = ErrorCode | 'Timeout' | 'Disconnected'

export class IpcRequestError extends Error {
  public constructor(
    public readonly code: IpcFailureCode,
    message: string
  ) {
    super(message)
    this.name = 'IpcRequestError'
  }
}

export type Unsubscribe = () => void

export interface RequestOptions {
  timeoutMs?: number
}

export interface IIpcClient {
  readonly state: ConnectionState
  connect(): void
  retryNow(): void
  disconnect(): void
  request<TName extends CommandName>(
    command: TName,
    payload: CommandMap[TName]['request'],
    options?: RequestOptions
  ): Promise<CommandMap[TName]['response']>
  onEvent<TName extends EventName>(
    event: TName,
    handler: (payload: EventMap[TName]) => void
  ): Unsubscribe
  onStateChange(handler: (state: ConnectionState) => void): Unsubscribe
}
