import { BrowserWindow, session } from 'electron'
import type { BrowserWindowConstructorOptions } from 'electron'

interface OpenAuthWindow {
  window: BrowserWindow
  dismissed: () => void
  closing: boolean
}

export class AuthWindows {
  private readonly open = new Map<string, OpenAuthWindow>()

  public show(key: string, url: string, title: string, dismissed: () => void): void {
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
    const parent = BrowserWindow.getFocusedWindow() ?? undefined
    const options: BrowserWindowConstructorOptions = {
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
      options.parent = parent
      options.modal = true
    }
    const window = new BrowserWindow(options)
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
      if (!target.startsWith('https://')) {
        event.preventDefault()
      }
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
