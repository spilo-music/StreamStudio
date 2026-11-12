import { app, ipcMain, Menu, Tray } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import { isAppPreferences } from '@Common/AppPreferences'
import type { AppPreferences } from '@Common/AppPreferences'
import type { BackendSupervisor } from './BackendSupervisor'
import type { MainWindow } from './MainWindow'
import { applyPriority } from './ProcessPriority'
import { mt, setMainLanguage } from './MainI18n'

export class AppPreferencesBridge {
  private preferences: AppPreferences = {
    language: 'en',
    confirmExit: false,
    showTrayIcon: false,
    processPriority: 'Normal'
  }
  private tray: Tray | null = null
  private unsubscribe: (() => void) | null = null

  public constructor(
    private readonly window: MainWindow,
    private readonly supervisor: BackendSupervisor
  ) {}

  public register(): void {
    this.window.setCloseGuard(() => this.preferences.confirmExit)
    ipcMain.handle(BridgeChannels.AppPreferences, (_event, value: unknown) => {
      if (!isAppPreferences(value)) {
        throw new Error('The preferences are not valid')
      }
      this.apply(value)
    })
    this.unsubscribe = this.supervisor.onStatus((status) => {
      if (status.state === 'Running') {
        this.applyBackendPriority()
      }
    })
  }

  private apply(next: AppPreferences): void {
    const previous = this.preferences
    this.preferences = next
    if (previous.language !== next.language) {
      setMainLanguage(next.language)
      this.refreshTrayMenu()
    }
    if (previous.showTrayIcon !== next.showTrayIcon) {
      void this.updateTray()
    }
    if (previous.processPriority !== next.processPriority) {
      applyPriority(process.pid, next.processPriority)
      this.applyBackendPriority()
    }
  }

  private applyBackendPriority(): void {
    const processId = this.supervisor.processId()
    if (processId !== null) {
      applyPriority(processId, this.preferences.processPriority)
    }
  }

  private wantsTray(): boolean {
    return this.preferences.showTrayIcon
  }

  private hasTray(): boolean {
    return this.tray !== null
  }

  private async updateTray(): Promise<void> {
    if (!this.preferences.showTrayIcon) {
      this.tray?.destroy()
      this.tray = null
      return
    }
    if (this.tray !== null) {
      return
    }
    const icon = await app.getFileIcon(process.execPath, { size: 'small' })
    if (!this.wantsTray() || this.hasTray()) {
      return
    }
    const tray = new Tray(icon)
    tray.setToolTip('StreamStudio')
    tray.setContextMenu(this.trayMenu())
    tray.on('click', () => {
      this.window.focus()
    })
    this.tray = tray
  }

  private trayMenu(): Menu {
    return Menu.buildFromTemplate([
      {
        label: mt('Show StreamStudio'),
        click: () => {
          this.window.focus()
        }
      },
      { type: 'separator' },
      {
        label: mt('Quit'),
        click: () => {
          app.quit()
        }
      }
    ])
  }

  private refreshTrayMenu(): void {
    this.tray?.setContextMenu(this.trayMenu())
  }

  public dispose(): void {
    this.unsubscribe?.()
    this.tray?.destroy()
    this.tray = null
  }
}
