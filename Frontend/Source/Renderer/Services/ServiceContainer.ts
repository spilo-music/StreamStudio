import type { DesktopBridge } from '@Common/BridgeContract'
import type { IIpcClient } from './IIpcClient'

export interface ServiceContainer {
  readonly ipcClient: IIpcClient
  readonly desktop: DesktopBridge
}
