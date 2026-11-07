import { ipcMain, sharedTexture } from 'electron'
import type { IpcMainInvokeEvent, SharedTextureImported } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { PreviewSurfaceInfo } from '@Common/BridgeContract'

const SupportedFormats = ['rgba', 'bgra', 'rgbaf16']
const MaximumSurfaces = 8

export class PreviewSurfaceHost {
  private imported: SharedTextureImported[] = []

  public register(): void {
    ipcMain.handle(BridgeChannels.ImportPreview, (event, info: PreviewSurfaceInfo) =>
      this.import(event, info)
    )
    ipcMain.handle(BridgeChannels.ReleasePreview, () => {
      this.release()
    })
  }

  public release(): void {
    for (const texture of this.imported) {
      texture.release()
    }
    this.imported = []
  }

  private async import(event: IpcMainInvokeEvent, info: PreviewSurfaceInfo): Promise<void> {
    if (
      !SupportedFormats.includes(info.pixelFormat) ||
      info.handles.length === 0 ||
      info.handles.length > MaximumSurfaces ||
      !Number.isInteger(info.width) ||
      !Number.isInteger(info.height) ||
      info.width <= 0 ||
      info.height <= 0
    ) {
      throw new Error('invalid preview surface description')
    }
    this.release()
    const format = info.pixelFormat as 'rgba' | 'bgra' | 'rgbaf16'
    for (const [index, value] of info.handles.entries()) {
      const handle = Buffer.alloc(8)
      handle.writeBigUInt64LE(BigInt(value))
      const texture = sharedTexture.importSharedTexture({
        textureInfo: {
          pixelFormat: format,
          codedSize: { width: info.width, height: info.height },
          colorSpace: { primaries: 'bt709', transfer: 'srgb', matrix: 'rgb', range: 'full' },
          handle: { ntHandle: handle }
        }
      })
      this.imported.push(texture)
      await sharedTexture.sendSharedTexture(
        { frame: event.sender.mainFrame, importedSharedTexture: texture },
        index
      )
    }
  }
}
