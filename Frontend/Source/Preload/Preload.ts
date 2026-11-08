import { contextBridge, ipcRenderer, sharedTexture } from 'electron'
import type { SharedTextureImported } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type {
  BackendEndpoint,
  DesktopBridge,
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

  public setCaptureProtection(enabled: boolean): Promise<void> {
    return ipcRenderer.invoke(BridgeChannels.CaptureProtection, enabled) as Promise<void>
  }

  public pickFile(): Promise<string | null> {
    return ipcRenderer.invoke(BridgeChannels.PickFile) as Promise<string | null>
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
  onSupervisorStatus: (listener: (status: SupervisorStatus) => void) =>
    bridge.onSupervisorStatus(listener),
  importPreviewSurface: (info: PreviewSurfaceInfo) => bridge.importPreviewSurface(info),
  releasePreviewSurface: () => bridge.releasePreviewSurface(),
  drawPreviewSurface: (index: number, width: number, height: number) =>
    bridge.drawPreviewSurface(index, width, height)
} satisfies DesktopBridge)
