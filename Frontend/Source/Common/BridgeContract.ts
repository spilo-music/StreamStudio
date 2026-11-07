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

export interface DesktopBridge {
  getBackendEndpoint(): Promise<BackendEndpoint>
  getSupervisorStatus(): Promise<SupervisorStatus>
  pickFile(): Promise<string | null>
  onSupervisorStatus(listener: (status: SupervisorStatus) => void): Unsubscribe
}

export const BridgeChannels = {
  GetEndpoint: 'backend:getEndpoint',
  GetStatus: 'backend:getStatus',
  StatusChanged: 'backend:statusChanged',
  PickFile: 'dialog:pickFile'
} as const
