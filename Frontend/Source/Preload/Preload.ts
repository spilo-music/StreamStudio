import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type {
  BackendEndpoint,
  DesktopBridge,
  SupervisorStatus,
  Unsubscribe
} from '@Common/BridgeContract'

class ElectronDesktopBridge implements DesktopBridge {
  public getBackendEndpoint(): Promise<BackendEndpoint> {
    return ipcRenderer.invoke(BridgeChannels.GetEndpoint) as Promise<BackendEndpoint>
  }

  public getSupervisorStatus(): Promise<SupervisorStatus> {
    return ipcRenderer.invoke(BridgeChannels.GetStatus) as Promise<SupervisorStatus>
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
  onSupervisorStatus: (listener: (status: SupervisorStatus) => void) =>
    bridge.onSupervisorStatus(listener)
} satisfies DesktopBridge)
