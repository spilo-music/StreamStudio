import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  LiveStatus,
  PendingLink,
  StreamInfoInput,
  StreamPreparation
} from './AccountContract'
import type { AppPreferences } from './AppPreferences'
import type { UpdateStatus, WhatsNew } from './UpdateContract'
import type { XboxStatus } from './XboxContract'
import type { HardwareInfo, NetworkProgress, NetworkResult } from './SystemContract'

export type SupervisorState = 'Stopped' | 'Starting' | 'Running' | 'Restarting' | 'Failed'

export interface SupervisorStatus {
  state: SupervisorState
  restartCount: number
  lastExitCode: number | null
}

export interface BackendEndpoint {
  url: string
  frameUrl: string
}

export type Unsubscribe = () => void

export interface GlobalHotkeyBinding {
  action: string
  accelerator: string
}

export interface PreviewSurfaceInfo {
  width: number
  height: number
  pixelFormat: string
  handles: number[]
}

export interface DesktopBridge {
  getBackendEndpoint(): Promise<BackendEndpoint>
  getSupervisorStatus(): Promise<SupervisorStatus>
  pickFile(): Promise<string | null>
  setCaptureProtection(enabled: boolean): Promise<void>
  setAppPreferences(preferences: AppPreferences): Promise<void>
  onSupervisorStatus(listener: (status: SupervisorStatus) => void): Unsubscribe
  importPreviewSurface(info: PreviewSurfaceInfo): Promise<void>
  releasePreviewSurface(): Promise<void>
  drawPreviewSurface(index: number, width: number, height: number): boolean
  getAccounts(): Promise<AccountStatus[]>
  linkAccount(provider: AccountProvider): Promise<PendingLink>
  cancelAccountLink(provider: AccountProvider): Promise<void>
  openOAuthConfig(): Promise<void>
  unlinkAccount(provider: AccountProvider): Promise<void>
  prepareStream(provider: AccountProvider, info: StreamInfoInput): Promise<StreamPreparation>
  searchCategories(query: string): Promise<CategoryMatch[]>
  checkLive(provider: AccountProvider): Promise<LiveStatus>
  onAccountsChanged(listener: (accounts: AccountStatus[]) => void): Unsubscribe
  getHardware(): Promise<HardwareInfo>
  measureNetwork(): Promise<NetworkResult>
  cancelNetworkTest(): Promise<void>
  onNetworkProgress(listener: (progress: NetworkProgress) => void): Unsubscribe
  getXbox(): Promise<XboxStatus>
  linkXbox(): Promise<void>
  cancelXboxLink(): Promise<void>
  unlinkXbox(): Promise<void>
  refreshXbox(): Promise<void>
  xboxSourceUrl(consoleId: string, quality: number, enhance: string): Promise<string>
  onXboxChanged(listener: (status: XboxStatus) => void): Unsubscribe
  getUpdates(): Promise<UpdateStatus>
  checkForUpdates(): Promise<UpdateStatus>
  applyUpdate(): Promise<void>
  setUpdateChecks(enabled: boolean): Promise<void>
  getWhatsNew(): Promise<WhatsNew | null>
  dismissWhatsNew(): Promise<void>
  onUpdatesChanged(listener: (status: UpdateStatus) => void): Unsubscribe
  setGlobalHotkeys(bindings: GlobalHotkeyBinding[]): Promise<string[]>
  onGlobalHotkey(listener: (action: string) => void): Unsubscribe
  copyDiagnostics(): Promise<number>
}

export const BridgeChannels = {
  GetEndpoint: 'backend:getEndpoint',
  GetStatus: 'backend:getStatus',
  StatusChanged: 'backend:statusChanged',
  PickFile: 'dialog:pickFile',
  CaptureProtection: 'window:captureProtection',
  AppPreferences: 'app:preferences',
  ImportPreview: 'preview:import',
  ReleasePreview: 'preview:release',
  AccountsGet: 'accounts:get',
  AccountsLink: 'accounts:link',
  AccountsCancel: 'accounts:cancel',
  AccountsUnlink: 'accounts:unlink',
  AccountsPrepare: 'accounts:prepare',
  AccountsSearch: 'accounts:search',
  AccountsLive: 'accounts:live',
  AccountsOpenConfig: 'accounts:openConfig',
  AccountsChanged: 'accounts:changed',
  SystemHardware: 'system:hardware',
  SystemNetwork: 'system:network',
  SystemNetworkCancel: 'system:networkCancel',
  SystemNetworkProgress: 'system:networkProgress',
  XboxGet: 'xbox:get',
  XboxLink: 'xbox:link',
  XboxCancel: 'xbox:cancel',
  XboxUnlink: 'xbox:unlink',
  XboxRefresh: 'xbox:refresh',
  XboxSourceUrl: 'xbox:sourceUrl',
  XboxChanged: 'xbox:changed',
  UpdatesGet: 'updates:get',
  UpdatesCheck: 'updates:check',
  UpdatesApply: 'updates:apply',
  UpdatesAutomatic: 'updates:automatic',
  UpdatesWhatsNew: 'updates:whatsnew',
  UpdatesWhatsNewDismiss: 'updates:whatsnew-dismiss',
  UpdatesChanged: 'updates:changed',
  HotkeysSet: 'hotkeys:set',
  HotkeysPressed: 'hotkeys:pressed',
  DiagnosticsCopy: 'diagnostics:copy'
} as const
