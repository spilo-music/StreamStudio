import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import { InstallerChannels } from '@Common/InstallerContract'
import type {
  DirectoryCheck,
  InstallerBridge,
  InstallerState,
  InstallOptions,
  InstallProgress,
  UninstallOptions
} from '@Common/InstallerContract'

const bridge: InstallerBridge = {
  getState: () => ipcRenderer.invoke(InstallerChannels.GetState) as Promise<InstallerState>,
  chooseDirectory: (current) =>
    ipcRenderer.invoke(InstallerChannels.ChooseDirectory, current) as Promise<string | null>,
  checkDirectory: (dir) =>
    ipcRenderer.invoke(InstallerChannels.CheckDirectory, dir) as Promise<DirectoryCheck>,
  install: (options: InstallOptions) =>
    ipcRenderer.invoke(InstallerChannels.Install, options) as Promise<void>,
  uninstall: (options: UninstallOptions) =>
    ipcRenderer.invoke(InstallerChannels.Uninstall, options) as Promise<void>,
  launch: () => ipcRenderer.invoke(InstallerChannels.Launch) as Promise<void>,
  closeWindow: () => ipcRenderer.invoke(InstallerChannels.Close) as Promise<void>,
  minimizeWindow: () => ipcRenderer.invoke(InstallerChannels.Minimize) as Promise<void>,
  onProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: InstallProgress): void => {
      listener(progress)
    }
    ipcRenderer.on(InstallerChannels.Progress, handler)
    return () => {
      ipcRenderer.removeListener(InstallerChannels.Progress, handler)
    }
  }
}

contextBridge.exposeInMainWorld('installer', bridge)
