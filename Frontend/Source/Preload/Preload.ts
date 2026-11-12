import { contextBridge, ipcRenderer, sharedTexture } from 'electron'
import type { SharedTextureImported } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  LiveStatus,
  PendingLink,
  StreamInfoInput,
  StreamPreparation
} from '@Common/AccountContract'
import type { AppPreferences } from '@Common/AppPreferences'
import type { UpdateStatus, WhatsNew } from '@Common/UpdateContract'
import type { XboxStatus } from '@Common/XboxContract'
import type { HardwareInfo, NetworkProgress, NetworkResult } from '@Common/SystemContract'
import type {
  BackendEndpoint,
  DesktopBridge,
  GlobalHotkeyBinding,
  PreviewSurfaceInfo,
  SupervisorStatus,
  Unsubscribe
} from '@Common/BridgeContract'

const previewSurfaces = new Map<number, SharedTextureImported>()
const PreviewCanvasId = 'preview-canvas'

sharedTexture.setSharedTextureReceiver(({ importedSharedTexture }, index: number) => {
  previewSurfaces.get(index)?.release()
  previewSurfaces.set(index, importedSharedTexture)
  return Promise.resolve()
})

function releaseSurfaces(): void {
  for (const surface of previewSurfaces.values()) {
    surface.release()
  }
  previewSurfaces.clear()
}

class ElectronDesktopBridge implements DesktopBridge {
  public async importPreviewSurface(info: PreviewSurfaceInfo): Promise<void> {
    releaseSurfaces()
    await (ipcRenderer.invoke(BridgeChannels.ImportPreview, info) as Promise<void>)
  }

  public async releasePreviewSurface(): Promise<void> {
    releaseSurfaces()
    await (ipcRenderer.invoke(BridgeChannels.ReleasePreview) as Promise<void>)
  }

  public drawPreviewSurface(index: number, width: number, height: number): boolean {
    const canvas = document.getElementById(PreviewCanvasId)
    const surface = previewSurfaces.get(index)
    if (!(canvas instanceof HTMLCanvasElement) || surface === undefined) {
      return false
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const context = canvas.getContext('2d')
    if (context === null) {
      return false
    }
    const frame = surface.getVideoFrame()
    context.globalCompositeOperation = 'source-over'
    context.fillStyle = '#000'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(frame, 0, 0, width, height)
    frame.close()
    return true
  }

  public getBackendEndpoint(): Promise<BackendEndpoint> {
    return ipcRenderer.invoke(BridgeChannels.GetEndpoint) as Promise<BackendEndpoint>
  }

  public getSupervisorStatus(): Promise<SupervisorStatus> {
    return ipcRenderer.invoke(BridgeChannels.GetStatus) as Promise<SupervisorStatus>
  }

  public setAppPreferences(preferences: AppPreferences): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.AppPreferences, preferences) as Promise<void>
  }

  public setCaptureProtection(enabled: boolean): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.CaptureProtection, enabled) as Promise<void>
  }

  public pickFile(): Promise<string | null> {
    return ipcRenderer.invoke(BridgeChannels.PickFile) as Promise<string | null>
  }

  public getAccounts(): Promise<AccountStatus[]> {
    return ipcRenderer.invoke(BridgeChannels.AccountsGet) as Promise<AccountStatus[]>
  }

  public linkAccount(provider: AccountProvider): Promise<PendingLink> {
    return ipcRenderer.invoke(BridgeChannels.AccountsLink, provider) as Promise<PendingLink>
  }

  public cancelAccountLink(provider: AccountProvider): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.AccountsCancel, provider) as Promise<void>
  }

  public openOAuthConfig(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.AccountsOpenConfig) as Promise<void>
  }

  public unlinkAccount(provider: AccountProvider): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.AccountsUnlink, provider) as Promise<void>
  }

  public prepareStream(
    provider: AccountProvider,
    info: StreamInfoInput
  ): Promise<StreamPreparation> {
    return ipcRenderer.invoke(
      BridgeChannels.AccountsPrepare,
      provider,
      info
    ) as Promise<StreamPreparation>
  }

  public checkLive(provider: AccountProvider): Promise<LiveStatus> {
    return ipcRenderer.invoke(BridgeChannels.AccountsLive, provider) as Promise<LiveStatus>
  }

  public searchCategories(query: string): Promise<CategoryMatch[]> {
    return ipcRenderer.invoke(BridgeChannels.AccountsSearch, query) as Promise<CategoryMatch[]>
  }

  public onAccountsChanged(listener: (accounts: AccountStatus[]) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, accounts: AccountStatus[]): void => {
      listener(accounts)
    }
    ipcRenderer.on(BridgeChannels.AccountsChanged, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.AccountsChanged, handler)
    }
  }

  public getHardware(): Promise<HardwareInfo> {
    return ipcRenderer.invoke(BridgeChannels.SystemHardware) as Promise<HardwareInfo>
  }

  public measureNetwork(): Promise<NetworkResult> {
    return ipcRenderer.invoke(BridgeChannels.SystemNetwork) as Promise<NetworkResult>
  }

  public cancelNetworkTest(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.SystemNetworkCancel) as Promise<void>
  }

  public onNetworkProgress(listener: (progress: NetworkProgress) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, progress: NetworkProgress): void => {
      listener(progress)
    }
    ipcRenderer.on(BridgeChannels.SystemNetworkProgress, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.SystemNetworkProgress, handler)
    }
  }

  public getXbox(): Promise<XboxStatus> {
    return ipcRenderer.invoke(BridgeChannels.XboxGet) as Promise<XboxStatus>
  }

  public linkXbox(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.XboxLink) as Promise<void>
  }

  public cancelXboxLink(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.XboxCancel) as Promise<void>
  }

  public unlinkXbox(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.XboxUnlink) as Promise<void>
  }

  public refreshXbox(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.XboxRefresh) as Promise<void>
  }

  public xboxSourceUrl(consoleId: string, quality: number, enhance: string): Promise<string> {
    return ipcRenderer.invoke(
      BridgeChannels.XboxSourceUrl,
      consoleId,
      quality,
      enhance
    ) as Promise<string>
  }

  public getUpdates(): Promise<UpdateStatus> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesGet) as Promise<UpdateStatus>
  }

  public checkForUpdates(): Promise<UpdateStatus> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesCheck) as Promise<UpdateStatus>
  }

  public applyUpdate(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesApply) as Promise<void>
  }

  public getWhatsNew(): Promise<WhatsNew | null> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesWhatsNew) as Promise<WhatsNew | null>
  }

  public dismissWhatsNew(): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesWhatsNewDismiss) as Promise<void>
  }

  public setUpdateChecks(enabled: boolean): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.UpdatesAutomatic, enabled) as Promise<void>
  }

  public setGlobalHotkeys(bindings: GlobalHotkeyBinding[]): Promise<string[]> {
    return ipcRenderer.invoke(BridgeChannels.HotkeysSet, bindings) as Promise<string[]>
  }

  public onGlobalHotkey(listener: (action: string) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, action: string): void => {
      listener(action)
    }
    ipcRenderer.on(BridgeChannels.HotkeysPressed, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.HotkeysPressed, handler)
    }
  }

  public copyDiagnostics(): Promise<number> {
    return ipcRenderer.invoke(BridgeChannels.DiagnosticsCopy) as Promise<number>
  }

  public onUpdatesChanged(listener: (status: UpdateStatus) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, status: UpdateStatus): void => {
      listener(status)
    }
    ipcRenderer.on(BridgeChannels.UpdatesChanged, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.UpdatesChanged, handler)
    }
  }

  public onXboxChanged(listener: (status: XboxStatus) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, status: XboxStatus): void => {
      listener(status)
    }
    ipcRenderer.on(BridgeChannels.XboxChanged, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.XboxChanged, handler)
    }
  }

  public onSupervisorStatus(listener: (status: SupervisorStatus) => void): Unsubscribe {
    const handler = (_event: IpcRendererEvent, status: SupervisorStatus): void => {
      listener(status)
    }
    ipcRenderer.on(BridgeChannels.StatusChanged, handler)
    return () => {
      ipcRenderer.removeListener(BridgeChannels.StatusChanged, handler)
    }
  }
}

const bridge = new ElectronDesktopBridge()

contextBridge.exposeInMainWorld('desktop', {
  getBackendEndpoint: () => bridge.getBackendEndpoint(),
  getSupervisorStatus: () => bridge.getSupervisorStatus(),
  pickFile: () => bridge.pickFile(),
  setCaptureProtection: (enabled: boolean) => bridge.setCaptureProtection(enabled),
  setAppPreferences: (preferences: AppPreferences) => bridge.setAppPreferences(preferences),
  onSupervisorStatus: (listener: (status: SupervisorStatus) => void) =>
    bridge.onSupervisorStatus(listener),
  importPreviewSurface: (info: PreviewSurfaceInfo) => bridge.importPreviewSurface(info),
  releasePreviewSurface: () => bridge.releasePreviewSurface(),
  drawPreviewSurface: (index: number, width: number, height: number) =>
    bridge.drawPreviewSurface(index, width, height),
  getAccounts: () => bridge.getAccounts(),
  linkAccount: (provider: AccountProvider) => bridge.linkAccount(provider),
  cancelAccountLink: (provider: AccountProvider) => bridge.cancelAccountLink(provider),
  openOAuthConfig: () => bridge.openOAuthConfig(),
  unlinkAccount: (provider: AccountProvider) => bridge.unlinkAccount(provider),
  prepareStream: (provider: AccountProvider, info: StreamInfoInput) =>
    bridge.prepareStream(provider, info),
  searchCategories: (query: string) => bridge.searchCategories(query),
  checkLive: (provider: AccountProvider) => bridge.checkLive(provider),
  onAccountsChanged: (listener: (accounts: AccountStatus[]) => void) =>
    bridge.onAccountsChanged(listener),
  getHardware: () => bridge.getHardware(),
  measureNetwork: () => bridge.measureNetwork(),
  cancelNetworkTest: () => bridge.cancelNetworkTest(),
  onNetworkProgress: (listener: (progress: NetworkProgress) => void) =>
    bridge.onNetworkProgress(listener),
  getXbox: () => bridge.getXbox(),
  linkXbox: () => bridge.linkXbox(),
  cancelXboxLink: () => bridge.cancelXboxLink(),
  unlinkXbox: () => bridge.unlinkXbox(),
  refreshXbox: () => bridge.refreshXbox(),
  xboxSourceUrl: (consoleId: string, quality: number, enhance: string) =>
    bridge.xboxSourceUrl(consoleId, quality, enhance),
  onXboxChanged: (listener: (status: XboxStatus) => void) => bridge.onXboxChanged(listener),
  getUpdates: () => bridge.getUpdates(),
  checkForUpdates: () => bridge.checkForUpdates(),
  applyUpdate: () => bridge.applyUpdate(),
  setUpdateChecks: (enabled: boolean) => bridge.setUpdateChecks(enabled),
  getWhatsNew: () => bridge.getWhatsNew(),
  dismissWhatsNew: () => bridge.dismissWhatsNew(),
  setGlobalHotkeys: (bindings: GlobalHotkeyBinding[]) => bridge.setGlobalHotkeys(bindings),
  copyDiagnostics: () => bridge.copyDiagnostics(),
  onGlobalHotkey: (listener: (action: string) => void) => bridge.onGlobalHotkey(listener),
  onUpdatesChanged: (listener: (status: UpdateStatus) => void) => bridge.onUpdatesChanged(listener)
} satisfies DesktopBridge)
