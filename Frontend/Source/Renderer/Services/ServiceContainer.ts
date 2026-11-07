import type { DesktopBridge } from '@Common/BridgeContract'
import { BrowserSocket } from './BrowserSocket'
import { FrameClient } from './FrameClient'
import { WebCodecsVideoDecoder } from './WebCodecsVideoDecoder'
import type { IFrameClient } from './IFrameClient'
import { IpcClient } from './IpcClient'
import type { IIpcClient } from './IIpcClient'

export class ServiceContainer {
  public constructor(
    public readonly ipcClient: IIpcClient,
    public readonly frameClient: IFrameClient,
    public readonly desktop: DesktopBridge
  ) {}

  public static create(desktop: DesktopBridge): ServiceContainer {
    const ipcClient = new IpcClient(
      async () => (await desktop.getBackendEndpoint()).url,
      (url) => new BrowserSocket(url),
      { requestTimeoutMs: 15000, reconnectInitialDelayMs: 500, reconnectMaxDelayMs: 10000 }
    )
    const frameClient = new FrameClient(
      async () => (await desktop.getBackendEndpoint()).frameUrl,
      (url) => new BrowserSocket(url),
      (onFrame) => new WebCodecsVideoDecoder(onFrame),
      { reconnectInitialDelayMs: 500, reconnectMaxDelayMs: 5000 }
    )
    return new ServiceContainer(ipcClient, frameClient, desktop)
  }
}
