import type { XboxConsole, XboxQuality, XboxStatus } from '@Common/XboxContract'
import { describeError } from './DescribeError'
import type { StreamHost, XboxApi } from './XboxApi'
import type { LinkHandle, XboxTokenSource } from './XboxAuth'

export interface XboxAuthPort extends XboxTokenSource {
  isLinked(): boolean
  startLink(): Promise<LinkHandle>
  cancelLink(): void
  unlink(): void
}

export interface XboxServiceOptions {
  api: XboxApi
  auth: XboxAuthPort
  playerUrl: () => string
  onChange: () => void
  openUrl?: (url: string) => void
  sleep?: (milliseconds: number) => Promise<void>
  keepaliveMs?: number
  provisionTimeoutMs?: number
  pollMs?: number
}

interface ActiveSession {
  consoleId: string
  quality: XboxQuality
  host: StreamHost
  path: string
  keepalive: ReturnType<typeof setInterval>
}

export class XboxSessionError extends Error {}

interface Settled<T> {
  value?: T
  error?: unknown
}

async function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  try {
    return { value: await promise }
  } catch (error) {
    return { error }
  }
}

function describeList(label: string, result: Settled<XboxConsole[]>): string {
  if (result.error !== undefined) {
    return `${label}: failed (${describeError(result.error)})`
  }
  const count = result.value?.length ?? 0
  return `${label}: ${String(count)} console${count === 1 ? '' : 's'}`
}

export function mergeConsoles(
  streaming: readonly XboxConsole[],
  live: readonly XboxConsole[]
): XboxConsole[] {
  const merged = new Map<string, XboxConsole>()
  for (const entry of live) {
    merged.set(entry.id, entry)
  }
  for (const entry of streaming) {
    const known = merged.get(entry.id)
    merged.set(entry.id, {
      id: entry.id,
      name: entry.name !== '' ? entry.name : (known?.name ?? entry.id),
      powerState: entry.powerState !== '' ? entry.powerState : (known?.powerState ?? ''),
      consoleType: entry.consoleType !== '' ? entry.consoleType : (known?.consoleType ?? '')
    })
  }
  return [...merged.values()]
}

export class XboxService {
  private gamertag = ''
  private consoles: XboxConsole[] = []
  private consolesLoading = false
  private diagnostics: string[] = []
  private error = ''
  private pending: LinkHandle['pending'] | null = null
  private session: ActiveSession | null = null
  private openToken = 0
  private readonly sleep: (milliseconds: number) => Promise<void>

  public constructor(private readonly options: XboxServiceOptions) {
    this.sleep =
      options.sleep ??
      ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)))
  }

  public status(): XboxStatus {
    return {
      configured: true,
      linked: this.options.auth.isLinked(),
      gamertag: this.gamertag,
      pending: this.pending,
      error: this.error,
      consoles: this.consoles,
      consolesLoading: this.consolesLoading,
      diagnostics: this.diagnostics,
      playerUrl: this.options.playerUrl()
    }
  }

  private changed(): void {
    this.options.onChange()
  }

  public async link(): Promise<void> {
    this.error = ''
    this.options.auth.cancelLink()
    let handle: LinkHandle
    try {
      handle = await this.options.auth.startLink()
    } catch (error) {
      this.error = describeError(error, 'Could not start the sign-in')
      this.changed()
      throw error
    }
    this.pending = handle.pending
    this.changed()
    if (handle.pending.verificationUri.startsWith('https://')) {
      this.options.openUrl?.(handle.pending.verificationUri)
    }
    void handle.completed.then(
      async () => {
        this.pending = null
        this.changed()
        await this.refresh()
      },
      (error: unknown) => {
        this.pending = null
        this.error = describeError(error, 'The sign-in failed')
        this.changed()
      }
    )
  }

  public cancelLink(): void {
    this.options.auth.cancelLink()
    this.pending = null
    this.changed()
  }

  public async unlink(): Promise<void> {
    await this.closeSession()
    this.options.auth.unlink()
    this.gamertag = ''
    this.consoles = []
    this.error = ''
    this.pending = null
    this.changed()
  }

  public async refresh(): Promise<void> {
    if (!this.options.auth.isLinked()) {
      return
    }
    this.consolesLoading = true
    this.error = ''
    this.changed()
    const lines: string[] = []
    try {
      const web = await this.options.auth.webToken()
      const [name, live, home] = await Promise.all([
        this.options.api.gamertag(web).catch(() => ''),
        settle(this.options.api.consoles(web)),
        settle(
          this.options.auth.streamHost().then((host) => this.options.api.streamingConsoles(host))
        )
      ])
      lines.push(describeList('Xbox Live console list', live))
      lines.push(describeList('Streaming service list', home))
      this.gamertag = name
      this.consoles = mergeConsoles(home.value ?? [], live.value ?? [])
      if (this.consoles.length === 0 && live.error !== undefined && home.error !== undefined) {
        this.error = describeError(home.error, 'Could not load your Xbox consoles')
      }
    } catch (error) {
      this.error = describeError(error, 'Could not load your Xbox consoles')
      lines.push(`Sign-in check failed: ${describeError(error)}`)
    } finally {
      this.diagnostics = lines
      this.consolesLoading = false
      this.changed()
    }
  }

  public async openSession(consoleId: string, quality: XboxQuality): Promise<void> {
    await this.closeSession()
    if (!this.options.auth.isLinked()) {
      throw new XboxSessionError('Sign in to your Xbox account in Settings first.')
    }
    this.openToken += 1
    const token = this.openToken
    let host: StreamHost
    let sessionPath: string
    try {
      host = await this.options.auth.streamHost()
      sessionPath = (await this.options.api.startSession(host, consoleId, quality)).sessionPath
    } catch (error) {
      throw new XboxSessionError(describeError(error, 'Could not reach the Xbox service'))
    }
    const timeout = this.options.provisionTimeoutMs ?? 90_000
    const poll = this.options.pollMs ?? 1000
    const started = Date.now()
    let connected = false
    try {
      for (;;) {
        if (token !== this.openToken) {
          throw new XboxSessionError('The session was replaced by a newer one')
        }
        const state = await this.options.api.sessionState(host, quality, sessionPath)
        if (state === 'Provisioned') {
          break
        }
        if (state === 'Failed') {
          throw new XboxSessionError(
            'The console could not start streaming. Is it on and set up for remote play?'
          )
        }
        if (state === 'ReadyToConnect' && !connected) {
          connected = true
          await this.options.api.connectUser(
            host,
            quality,
            sessionPath,
            await this.options.auth.connectToken()
          )
        }
        if (Date.now() - started > timeout) {
          throw new XboxSessionError('The console took too long to answer')
        }
        await this.sleep(poll)
      }
    } catch (error) {
      await this.options.api.stopSession(host, quality, sessionPath).catch(() => undefined)
      throw error instanceof XboxSessionError
        ? error
        : new XboxSessionError(describeError(error, 'Could not reach the Xbox service'))
    }
    const keepalive = setInterval(() => {
      void this.options.api.keepalive(host, quality, sessionPath).catch(() => undefined)
    }, this.options.keepaliveMs ?? 30_000)
    this.session = { consoleId, quality, host, path: sessionPath, keepalive }
  }

  private requireSession(): ActiveSession {
    if (this.session === null) {
      throw new XboxSessionError('There is no active Xbox session')
    }
    return this.session
  }

  public async exchangeSdp(offer: string): Promise<string> {
    const session = this.requireSession()
    return await this.options.api.exchangeSdp(session.host, session.quality, session.path, offer)
  }

  public async exchangeIce(candidates: string[]): Promise<unknown[]> {
    const session = this.requireSession()
    return await this.options.api.exchangeIce(
      session.host,
      session.quality,
      session.path,
      candidates
    )
  }

  public hasSession(): boolean {
    return this.session !== null
  }

  public async closeSession(): Promise<void> {
    this.openToken += 1
    const session = this.session
    if (session === null) {
      return
    }
    this.session = null
    clearInterval(session.keepalive)
    await this.options.api
      .stopSession(session.host, session.quality, session.path)
      .catch(() => undefined)
  }
}
