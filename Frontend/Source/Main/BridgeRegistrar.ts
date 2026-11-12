import { ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { BackendEndpoint } from '@Common/BridgeContract'
import { AccountsBridge } from './Accounts/AccountsBridge'
import { AppPreferencesBridge } from './AppPreferencesBridge'
import { XboxBridge } from './Xbox/XboxBridge'
import { DiagnosticsBridge } from './Diagnostics/DiagnosticsBridge'
import { HotkeyBridge } from './Hotkeys/HotkeyBridge'
import { SystemBridge } from './System/SystemBridge'
import type { UpdateBridge } from './Updates/UpdateBridge'
import type { BackendSupervisor } from './BackendSupervisor'
import type { MainWindow } from './MainWindow'
import { PreviewSurfaceHost } from './PreviewSurfaceHost'

export class BridgeRegistrar {
  public constructor(
    private readonly endpoint: BackendEndpoint,
    private readonly supervisor: BackendSupervisor,
    private readonly window: MainWindow,
    private readonly updates: UpdateBridge
  ) {}

  private readonly previewSurfaces = new PreviewSurfaceHost()
  private xbox: XboxBridge | null = null
  private hotkeys: HotkeyBridge | null = null
  private preferences: AppPreferencesBridge | null = null

  public register(): void {
    this.previewSurfaces.register()
    new SystemBridge((channel, payload) => {
      this.window.send(channel, payload)
    }).register()
    this.xbox = new XboxBridge((channel, payload) => {
      this.window.send(channel, payload)
    })
    this.xbox.register()
    new AccountsBridge((channel, payload) => {
      this.window.send(channel, payload)
    }).register()
    this.hotkeys = new HotkeyBridge((channel, payload) => {
      this.window.send(channel, payload)
    })
    this.hotkeys.register()
    this.updates.register()
    this.preferences = new AppPreferencesBridge(this.window, this.supervisor)
    this.preferences.register()
    const updates = this.updates
    new DiagnosticsBridge(
      () => this.supervisor.getStatus(),
      () => updates.status()
    ).register()
    ipcMain.handle(BridgeChannels.GetEndpoint, () => this.endpoint)
    ipcMain.handle(BridgeChannels.GetStatus, () => this.supervisor.getStatus())
    ipcMain.handle(BridgeChannels.PickFile, () => this.window.pickFile())
    ipcMain.handle(BridgeChannels.CaptureProtection, (_event, enabled: unknown) => {
      if (typeof enabled === 'boolean') {
        this.window.setCaptureProtection(enabled)
      }
    })
    this.supervisor.onStatus((status) => {
      this.window.send(BridgeChannels.StatusChanged, status)
    })
  }

  public async dispose(): Promise<void> {
    this.hotkeys?.dispose()
    this.preferences?.dispose()
    this.updates.dispose()
    await this.xbox?.dispose()
  }
}
