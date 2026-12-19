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

export type Unsubscribe = () => void

export interface GlobalHotkeyBinding {
  action: string
  accelerator: string
}

export interface DesktopBridge {
  pickFile(): Promise<string | null>
  setCaptureProtection(enabled: boolean): Promise<void>
  setAppPreferences(preferences: AppPreferences): Promise<void>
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
