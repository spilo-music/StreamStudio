import { ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { BackendEndpoint } from '@Common/BridgeContract'
import { AccountsBridge } from './Accounts/AccountsBridge'
import { XboxBridge } from './Xbox/XboxBridge'
import { SystemBridge } from './System/SystemBridge'
import type { BackendSupervisor } from './BackendSupervisor'
import type { MainWindow } from './MainWindow'
import { PreviewSurfaceHost } from './PreviewSurfaceHost'

export class BridgeRegistrar {
  public constructor(
    private readonly endpoint: BackendEndpoint,
    private readonly supervisor: BackendSupervisor,
    private readonly window: MainWindow
  ) {}

  private readonly previewSurfaces = new PreviewSurfaceHost()
  private xbox: XboxBridge | null = null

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
    await this.xbox?.dispose()
  }
}
