export type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'ready' | 'reinstall' | 'error'

export interface WhatsNew {
  version: string
  notes: string
}

export interface UpdateStatus {
  supported: boolean
  phase: UpdatePhase
  currentVersion: string
  availableVersion: string
  notes: string
  progress: number
  error: string
  installerUrl: string
  lastCheckedAt: number
  lastResult: string
}
