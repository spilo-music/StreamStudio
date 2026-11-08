export type InstallerMode = 'install' | 'uninstall'

export interface ExistingInstall {
  dir: string
  version: string
}

export interface InstallerState {
  mode: InstallerMode
  appName: string
  version: string
  defaultDir: string
  existing: ExistingInstall | null
  payloadAvailable: boolean
  payloadMegabytes: number
}

export interface InstallOptions {
  dir: string
  desktopShortcut: boolean
  startMenuShortcut: boolean
  launchAfter: boolean
}

export interface UninstallOptions {
  removeUserData: boolean
}

export type InstallPhase = 'preparing' | 'extracting' | 'finishing' | 'removing' | 'done' | 'error'

export interface InstallProgress {
  phase: InstallPhase
  fraction: number
  detail: string
}

export interface DirectoryCheck {
  ok: boolean
  resolved: string
  message: string
}

export interface InstallerBridge {
  getState(): Promise<InstallerState>
  chooseDirectory(current: string): Promise<string | null>
  checkDirectory(dir: string): Promise<DirectoryCheck>
  install(options: InstallOptions): Promise<void>
  uninstall(options: UninstallOptions): Promise<void>
  launch(): Promise<void>
  closeWindow(): Promise<void>
  minimizeWindow(): Promise<void>
  onProgress(listener: (progress: InstallProgress) => void): () => void
}

export const InstallerChannels = {
  GetState: 'installer:getState',
  ChooseDirectory: 'installer:chooseDirectory',
  CheckDirectory: 'installer:checkDirectory',
  Install: 'installer:install',
  Uninstall: 'installer:uninstall',
  Launch: 'installer:launch',
  Close: 'installer:close',
  Minimize: 'installer:minimize',
  Progress: 'installer:progress'
} as const
