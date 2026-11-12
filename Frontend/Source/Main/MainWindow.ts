import { app, BrowserWindow, dialog, shell } from 'electron'
import { mt } from './MainI18n'

export interface RendererTarget {
  devServerUrl: string | undefined
  indexFile: string
}

export class MainWindow {
  private window: BrowserWindow | null = null
  private closeGuard: (() => boolean) | null = null
  private closing = false
  private asking = false

  public constructor(
    private readonly preloadPath: string,
    private readonly target: RendererTarget
  ) {}

  public async open(): Promise<void> {
    const window = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 600,
      show: false,
      backgroundColor: '#0a0b0c',
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0a0b0c', symbolColor: '#c4c7cc', height: 56 },
      title: 'StreamStudio',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    })
    this.window = window
    window.removeMenu()
    window.once('ready-to-show', () => {
      window.show()
    })
    app.on('before-quit', () => {
      this.closing = true
    })
    window.on('close', (event) => {
      if (this.closing || this.closeGuard === null || !this.closeGuard()) {
        return
      }
      event.preventDefault()
      this.askBeforeClosing(window)
    })
    window.on('closed', () => {
      this.window = null
    })
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) {
        void shell.openExternal(url)
      }
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, url) => {
      const allowed =
        this.target.devServerUrl !== undefined && url.startsWith(this.target.devServerUrl)
      if (!allowed) {
        event.preventDefault()
      }
    })
    if (this.target.devServerUrl !== undefined) {
      await window.loadURL(this.target.devServerUrl)
    } else {
      await window.loadFile(this.target.indexFile)
    }
  }

  public setCloseGuard(needsConfirmation: () => boolean): void {
    this.closeGuard = needsConfirmation
  }

  private askBeforeClosing(window: BrowserWindow): void {
    if (this.asking) {
      return
    }
    this.asking = true
    void dialog
      .showMessageBox(window, {
        type: 'question',
        title: 'StreamStudio',
        message: mt('Quit StreamStudio?'),
        detail: mt('A running stream or recording stops when the app closes.'),
        buttons: [mt('Quit'), mt('Cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      .then((answer) => {
        this.asking = false
        if (answer.response === 0) {
          this.closing = true
          window.close()
        }
      })
  }

  public setCaptureProtection(enabled: boolean): void {
    this.window?.setContentProtection(enabled)
  }

  public focus(): void {
    if (this.window === null) {
      return
    }
    if (this.window.isMinimized()) {
      this.window.restore()
    }
    this.window.focus()
  }

  public async pickFile(): Promise<string | null> {
    if (this.window === null) {
      return null
    }
    const result = await dialog.showOpenDialog(this.window, { properties: ['openFile'] })
    return result.canceled || result.filePaths.length === 0 ? null : (result.filePaths[0] ?? null)
  }

  public send(channel: string, payload: unknown): void {
    if (this.window !== null && !this.window.isDestroyed()) {
      this.window.webContents.send(channel, payload)
    }
  }
}
