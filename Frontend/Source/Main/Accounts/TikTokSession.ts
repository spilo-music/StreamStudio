import { BrowserWindow, session } from 'electron'
import type { Session } from 'electron'
import type { StreamPreparation, TikTokProvider } from './AccountTypes'
import { findStreamEndpoint, pairFromFields } from './TikTokEndpoint'

const Partition = 'persist:tiktok'
const LoginUrl = 'https://www.tiktok.com/login'
const ProducerUrls = [
  'https://livecenter.tiktok.com/producer',
  'https://www.tiktok.com/live/producer',
  'https://www.tiktok.com/live'
]
const SessionCookie = 'sessionid'
const PollMs = 1000
const SignInTimeoutMs = 10 * 60_000
const StreamTimeoutMs = 8 * 60_000
const ProducerHint =
  'TikTok LIVE - open the LIVE producer and press Go LIVE, StreamStudio takes the key'

const NotFoundScan = `(() => {
  const text = (document.title + ' ' + (document.body ? document.body.innerText : '')).slice(0, 400)
  return /(^|\\s)404(\\s|$)|page not found|couldn.t find this page/i.test(text)
})()`

const ProducerLinkScan = `(() => {
  if (location.href.includes('producer')) {
    return ''
  }
  const link = document.querySelector('a[href*="producer"]')
  return link ? link.href : ''
})()`

const FieldScan = `(() => {
  const values = [...document.querySelectorAll('input, textarea')].map((field) => field.value || '')
  const text = document.body ? document.body.innerText : ''
  const pushed = text.match(/rtmps?:\\/\\/[^\\s]+/gi) || []
  return values.concat(pushed)
})()`

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export class TikTokSession implements TikTokProvider {
  private window: BrowserWindow | null = null
  private cancelled = false

  private get store(): Session {
    const store = session.fromPartition(Partition)
    store.setPermissionCheckHandler(() => false)
    store.setPermissionRequestHandler((_contents, _permission, decide) => {
      decide(false)
    })
    return store
  }

  public async isSignedIn(): Promise<boolean> {
    const cookies = await this.store.cookies.get({
      url: 'https://www.tiktok.com',
      name: SessionCookie
    })
    return cookies.length > 0
  }

  private open(url: string, title: string): BrowserWindow {
    this.closeWindow()
    const parent = BrowserWindow.getFocusedWindow() ?? undefined
    const window = new BrowserWindow({
      width: 980,
      height: 760,
      minWidth: 520,
      minHeight: 600,
      show: false,
      title,
      backgroundColor: '#ffffff',
      autoHideMenuBar: true,
      ...(parent === undefined ? {} : { parent }),
      webPreferences: {
        session: this.store,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false
      }
    })
    this.window = window
    window.removeMenu()
    window.once('ready-to-show', () => {
      window.show()
    })
    window.on('page-title-updated', (event) => {
      event.preventDefault()
    })
    window.webContents.setWindowOpenHandler(({ url: target }) => {
      if (target.startsWith('https://')) {
        void window.loadURL(target)
      }
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, target) => {
      if (!target.startsWith('https://')) {
        event.preventDefault()
      }
    })
    void window.loadURL(url).catch(() => undefined)
    return window
  }

  private closeWindow(): void {
    const window = this.window
    this.window = null
    if (window !== null && !window.isDestroyed()) {
      window.close()
    }
  }

  private wasCancelled(): boolean {
    return this.cancelled
  }

  public cancel(): void {
    this.cancelled = true
    this.closeWindow()
  }

  private async identity(): Promise<{ id: string; name: string }> {
    try {
      const response = await this.store.fetch(
        'https://www.tiktok.com/passport/web/account/info/?aid=1459&app_language=en&device_platform=web_pc'
      )
      const body = (await response.json()) as { data?: Record<string, unknown> }
      const data = body.data ?? {}
      const name = [data['screen_name'], data['username']].find(
        (value): value is string => typeof value === 'string' && value !== ''
      )
      const id = [data['user_id_str'], data['user_id']].find(
        (value): value is string => typeof value === 'string' && value !== ''
      )
      return { id: id ?? 'tiktok', name: name ?? 'TikTok' }
    } catch {
      return { id: 'tiktok', name: 'TikTok' }
    }
  }

  public async signIn(): Promise<{ id: string; name: string } | null> {
    this.cancelled = false
    if (await this.isSignedIn()) {
      return this.identity()
    }
    const window = this.open(LoginUrl, 'TikTok')
    const watch = { closed: false }
    window.on('closed', () => {
      watch.closed = true
    })
    const deadline = Date.now() + SignInTimeoutMs
    while (!watch.closed && !this.wasCancelled() && Date.now() < deadline) {
      await wait(PollMs)
      if (await this.isSignedIn()) {
        await wait(PollMs)
        this.closeWindow()
        return this.identity()
      }
    }
    this.closeWindow()
    return null
  }

  public async fetchStream(): Promise<StreamPreparation | null> {
    this.cancelled = false
    let urlIndex = 0
    let jumped = false
    const window = this.open(ProducerUrls[urlIndex] ?? '', 'TikTok LIVE')
    const contents = window.webContents
    window.setTitle(ProducerHint)
    const watch = { closed: false }
    window.on('closed', () => {
      watch.closed = true
    })
    const result: { found: StreamPreparation | null } = { found: null }
    const bodies = new Map<string, string>()
    try {
      contents.debugger.attach('1.3')
      await contents.debugger.sendCommand('Network.enable')
      contents.debugger.on('message', (_event, method, params: Record<string, unknown>) => {
        const requestId = typeof params['requestId'] === 'string' ? params['requestId'] : ''
        if (method === 'Network.responseReceived') {
          const response = params['response'] as { url?: string } | undefined
          if (requestId !== '' && /webcast|live|room|stream/i.test(response?.url ?? '')) {
            bodies.set(requestId, response?.url ?? '')
          }
        } else if (method === 'Network.loadingFinished' && bodies.has(requestId)) {
          bodies.delete(requestId)
          void contents.debugger
            .sendCommand('Network.getResponseBody', { requestId })
            .then((reply: { body?: string }) => {
              result.found ??= findStreamEndpoint(reply.body ?? '')
            })
            .catch(() => undefined)
        }
      })
    } catch {
      result.found = null
    }
    const deadline = Date.now() + StreamTimeoutMs
    while (
      result.found === null &&
      !watch.closed &&
      !this.wasCancelled() &&
      Date.now() < deadline
    ) {
      await wait(PollMs)
      if (contents.isDestroyed()) {
        break
      }
      try {
        const missing = (await contents.executeJavaScript(NotFoundScan)) as unknown
        if (missing === true && urlIndex < ProducerUrls.length - 1) {
          urlIndex += 1
          void window.loadURL(ProducerUrls[urlIndex] ?? '').catch(() => undefined)
          continue
        }
        const producer = (await contents.executeJavaScript(ProducerLinkScan)) as unknown
        if (typeof producer === 'string' && producer.startsWith('https://') && !jumped) {
          jumped = true
          void window.loadURL(producer).catch(() => undefined)
          continue
        }
        const values = (await contents.executeJavaScript(FieldScan)) as unknown
        if (Array.isArray(values)) {
          result.found ??= pairFromFields(
            values.filter((value): value is string => typeof value === 'string')
          )
        }
      } catch {
        continue
      }
    }
    if (!contents.isDestroyed() && contents.debugger.isAttached()) {
      contents.debugger.detach()
    }
    this.closeWindow()
    return result.found
  }

  public async signOut(): Promise<void> {
    this.cancel()
    await this.store.clearStorageData().catch(() => undefined)
    await this.store.clearCache().catch(() => undefined)
  }
}
