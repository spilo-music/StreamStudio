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
  onSupervisorStatus(listener: (status: SupervisorStatus) => void): Unsubscribe
  importPreviewSurface(info: PreviewSurfaceInfo): Promise<void>
  releasePreviewSurface(): Promise<void>
  drawPreviewSurface(index: number, width: number, height: number): boolean
}

export const BridgeChannels = {
  GetEndpoint: 'backend:getEndpoint',
  GetStatus: 'backend:getStatus',
  StatusChanged: 'backend:statusChanged',
  PickFile: 'dialog:pickFile',
  ImportPreview: 'preview:import',
  ReleasePreview: 'preview:release'
} as const
