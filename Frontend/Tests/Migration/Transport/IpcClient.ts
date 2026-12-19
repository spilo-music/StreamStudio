import { ProtocolVersion } from '@Protocol/ProtocolTypes'
import type {
  CommandMap,
  CommandName,
  ErrorBody,
  EventMap,
  EventName,
  ResponseEnvelope
} from '@Protocol/ProtocolTypes'
import { IpcRequestError } from '@Renderer/Services/IIpcClient'
import type {
  ConnectionState,
  IIpcClient,
  RequestOptions,
  Unsubscribe
} from '@Renderer/Services/IIpcClient'
import type { ISocket, SocketFactory } from './ISocket'

export interface IpcClientOptions {
  requestTimeoutMs: number
  reconnectInitialDelayMs: number
  reconnectMaxDelayMs: number
}

interface PendingRequest {
  resolve: (payload: unknown) => void
  reject: (error: IpcRequestError) => void
  timer: ReturnType<typeof setTimeout>
}

type EventHandler = (payload: unknown) => void

export class IpcClient implements IIpcClient {
  private socket: ISocket | null = null
  private generation = 0
  private currentState: ConnectionState = 'Disconnected'
  private wanted = false
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private readonly pending = new Map<string, PendingRequest>()
  private readonly eventHandlers = new Map<string, Set<EventHandler>>()
  private readonly stateHandlers = new Set<(state: ConnectionState) => void>()

  public constructor(
    private readonly resolveUrl: () => Promise<string>,
    private readonly createSocket: SocketFactory,
    private readonly options: IpcClientOptions
  ) {}

  public get state(): ConnectionState {
    return this.currentState
  }

  public connect(): void {
    if (this.wanted) {
      return
    }
    this.wanted = true
    void this.open()
  }

  public retryNow(): void {
    if (!this.wanted || this.currentState === 'Connected' || this.reconnectTimer === null) {
      return
    }
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.reconnectAttempt = 0
    void this.open()
  }

  public disconnect(): void {
    this.wanted = false
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.generation += 1
    this.socket?.close()
    this.socket = null
    this.failAllPending(new IpcRequestError('Disconnected', 'Client disconnected'))
    this.setState('Disconnected')
  }

  public request<TName extends CommandName>(
    command: TName,
    payload: CommandMap[TName]['request'],
    options?: RequestOptions
  ): Promise<CommandMap[TName]['response']> {
    const socket = this.socket
    if (socket === null || this.currentState !== 'Connected') {
      return Promise.reject(new IpcRequestError('Disconnected', 'Backend connection is not open'))
    }
    const id = crypto.randomUUID()
    return new Promise<CommandMap[TName]['response']>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new IpcRequestError('Timeout', `Request ${command} timed out`))
      }, options?.timeoutMs ?? this.options.requestTimeoutMs)
      this.pending.set(id, {
        resolve: (response) => {
          resolve(response as CommandMap[TName]['response'])
        },
        reject,
        timer
      })
      socket.send(
        JSON.stringify({ version: ProtocolVersion, id, type: 'request', command, payload })
      )
    })
  }

  public onEvent<TName extends EventName>(
    event: TName,
    handler: (payload: EventMap[TName]) => void
  ): Unsubscribe {
    const wrapper: EventHandler = (payload) => {
      handler(payload as EventMap[TName])
    }
    const handlers = this.eventHandlers.get(event) ?? new Set<EventHandler>()
    handlers.add(wrapper)
    this.eventHandlers.set(event, handlers)
    return () => {
      handlers.delete(wrapper)
    }
  }

  public onStateChange(handler: (state: ConnectionState) => void): Unsubscribe {
    this.stateHandlers.add(handler)
    return () => {
      this.stateHandlers.delete(handler)
    }
  }

  private async open(): Promise<void> {
    this.setState('Connecting')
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
      this.setState('Connected')
    }
    socket.onmessage = (event) => {
      this.handleMessage(event.data)
    }
    socket.onerror = () => {
      socket.close()
    }
    socket.onclose = () => {
      if (this.generation !== generation) {
        return
      }
      this.socket = null
      this.failAllPending(new IpcRequestError('Disconnected', 'Backend connection closed'))
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect(): void {
    if (!this.wanted) {
      return
    }
    this.setState('Connecting')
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

  private handleMessage(data: unknown): void {
    if (typeof data !== 'string') {
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return
    }
    if (typeof parsed !== 'object' || parsed === null || !('type' in parsed)) {
      return
    }
    if (parsed.type === 'response') {
      this.handleResponse(parsed as ResponseEnvelope)
    } else if (parsed.type === 'event' && 'event' in parsed && typeof parsed.event === 'string') {
      const payload: unknown = 'payload' in parsed ? parsed.payload : undefined
      for (const handler of this.eventHandlers.get(parsed.event) ?? []) {
        handler(payload)
      }
    }
  }

  private handleResponse(response: ResponseEnvelope): void {
    const request = this.pending.get(response.id)
    if (request === undefined) {
      return
    }
    this.pending.delete(response.id)
    clearTimeout(request.timer)
    if (response.ok) {
      request.resolve(response.payload)
    } else {
      const error: ErrorBody = response.error ?? { code: 'Internal', message: 'Unknown error' }
      request.reject(new IpcRequestError(error.code, error.message))
    }
  }

  private failAllPending(error: IpcRequestError): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(error)
    }
    this.pending.clear()
  }

  private setState(state: ConnectionState): void {
    if (this.currentState === state) {
      return
    }
    this.currentState = state
    for (const handler of this.stateHandlers) {
      handler(state)
    }
  }
}
