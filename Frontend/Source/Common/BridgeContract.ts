import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  PendingLink,
  StreamInfoInput,
  StreamPreparation
} from './AccountContract'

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
  onSupervisorStatus(listener: (status: SupervisorStatus) => void): Unsubscribe
  importPreviewSurface(info: PreviewSurfaceInfo): Promise<void>
  releasePreviewSurface(): Promise<void>
  drawPreviewSurface(index: number, width: number, height: number): boolean
  getAccounts(): Promise<AccountStatus[]>
  linkAccount(provider: AccountProvider): Promise<PendingLink>
  cancelAccountLink(provider: AccountProvider): Promise<void>
  unlinkAccount(provider: AccountProvider): Promise<void>
  prepareStream(provider: AccountProvider, info: StreamInfoInput): Promise<StreamPreparation>
  searchCategories(query: string): Promise<CategoryMatch[]>
  onAccountsChanged(listener: (accounts: AccountStatus[]) => void): Unsubscribe
}

export const BridgeChannels = {
  GetEndpoint: 'backend:getEndpoint',
  GetStatus: 'backend:getStatus',
  StatusChanged: 'backend:statusChanged',
  PickFile: 'dialog:pickFile',
  CaptureProtection: 'window:captureProtection',
  ImportPreview: 'preview:import',
  ReleasePreview: 'preview:release',
  AccountsGet: 'accounts:get',
  AccountsLink: 'accounts:link',
  AccountsCancel: 'accounts:cancel',
  AccountsUnlink: 'accounts:unlink',
  AccountsPrepare: 'accounts:prepare',
  AccountsSearch: 'accounts:search',
  AccountsChanged: 'accounts:changed'
} as const
