import { ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import { probeHardware } from './HardwareProbe'
import { measureNetwork } from './NetworkProbe'

export class SystemBridge {
  private running: AbortController | null = null

  public constructor(private readonly notify: (channel: string, payload: unknown) => void) {}

  public register(): void {
    ipcMain.handle(BridgeChannels.SystemHardware, () => probeHardware())
    ipcMain.handle(BridgeChannels.SystemNetwork, async () => {
      this.running?.abort()
      const controller = new AbortController()
      this.running = controller
      try {
        return await measureNetwork({
          fetcher: (url, init) => fetch(url, init),
          signal: controller.signal,
          onProgress: (progress) => {
            this.notify(BridgeChannels.SystemNetworkProgress, progress)
          }
        })
      } finally {
        if (this.running === controller) {
          this.running = null
        }
      }
    })
    ipcMain.handle(BridgeChannels.SystemNetworkCancel, () => {
      this.running?.abort()
    })
  }
}
