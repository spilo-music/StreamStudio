import { join } from 'node:path'
import { app, BrowserWindow, session } from 'electron'
import type { BrowserWindowConstructorOptions } from 'electron'

interface OpenAuthWindow {
  window: BrowserWindow
  dismissed: () => void
  closing: boolean
}

export interface AuthWindowOptions {
  key: string
  url: string
  title: string
  dismissed: () => void
  intercept?: { prefix: string; handle: (url: string) => void }
}

export class AuthWindows {
  private readonly open = new Map<string, OpenAuthWindow>()

  public show(options: AuthWindowOptions): void {
    const { key, url, title, dismissed, intercept } = options
    this.close(key)
    if (!url.startsWith('https://')) {
      return
    }
    const partition = `auth-${key}-${String(Date.now())}`
    const authSession = session.fromPartition(partition)
    authSession.setPermissionRequestHandler((_contents, _permission, decide) => {
      decide(false)
    })
    authSession.setPermissionCheckHandler(() => false)
    authSession.registerPreloadScript({
      type: 'frame',
      filePath: join(app.getAppPath(), 'Dist', 'Preload', 'AuthPreload.cjs')
    })
    const parent = BrowserWindow.getFocusedWindow() ?? undefined
    const windowOptions: BrowserWindowConstructorOptions = {
      width: 520,
      height: 720,
      minWidth: 420,
      minHeight: 560,
      show: false,
      title,
      backgroundColor: '#ffffff',
      autoHideMenuBar: true,
      webPreferences: {
        session: authSession,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false
      }
    }
    if (parent !== undefined) {
      windowOptions.parent = parent
      windowOptions.modal = true
    }
    const window = new BrowserWindow(windowOptions)
    const entry: OpenAuthWindow = { window, dismissed, closing: false }
    this.open.set(key, entry)
    window.removeMenu()
    window.once('ready-to-show', () => {
      window.show()
    })
    window.webContents.setWindowOpenHandler(({ url: target }) => {
      if (target.startsWith('https://')) {
        void window.loadURL(target)
      }
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, target) => {
      if (!caught(event, target) && !target.startsWith('https://')) {
        event.preventDefault()
      }
    })
    const caught = (event: { preventDefault: () => void }, target: string): boolean => {
      if (intercept === undefined || !target.startsWith(intercept.prefix)) {
        return false
      }
      event.preventDefault()
      this.close(key)
      intercept.handle(target)
      return true
    }
    window.webContents.on('will-redirect', (event, target) => {
      caught(event, target)
    })
    window.on('page-title-updated', (event) => {
      event.preventDefault()
    })
    window.on('closed', () => {
      if (this.open.get(key) === entry) {
        this.open.delete(key)
      }
      void authSession.clearStorageData().catch(() => undefined)
      void authSession.clearCache().catch(() => undefined)
      if (!entry.closing) {
        entry.dismissed()
      }
    })
    void window.loadURL(url).catch(() => undefined)
  }

  public close(key: string): void {
    const entry = this.open.get(key)
    if (entry === undefined) {
      return
    }
    entry.closing = true
    this.open.delete(key)
    if (!entry.window.isDestroyed()) {
      entry.window.close()
    }
  }

  public isOpen(key: string): boolean {
    return this.open.has(key)
  }
}
