import { ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { BackendEndpoint } from '@Common/BridgeContract'
import { AccountsBridge } from './Accounts/AccountsBridge'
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

  public register(): void {
    this.previewSurfaces.register()
    new SystemBridge((channel, payload) => {
      this.window.send(channel, payload)
    }).register()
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
}
