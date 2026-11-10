import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { UpdateStatus } from '@Common/UpdateContract'
import { launchApply, ResultFileName } from './ApplyUpdate'
import { CheckIntervalMs, FirstCheckDelayMs, InstallMarker, resolveUpdateUrl } from './UpdateConfig'
import { parseInstalledState } from './UpdateManifest'
import { UpdatePublicKey } from './UpdatePublicKey'
import { UpdateService } from './UpdateService'

interface ApplyResult {
  ok: boolean
  version: string
  message: string
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

function describeResult(source: string | null): string {
  if (source === null) {
    return ''
  }
  try {
    const result = JSON.parse(
      source.replace(new RegExp('^' + String.fromCharCode(0xfeff)), '')
    ) as Partial<ApplyResult>
    if (result.ok === true) {
      return `Updated to version ${result.version ?? ''}`.trim()
    }
    return `The last update could not be installed${result.message ? `: ${result.message}` : ''}. The previous version was restored.`
  } catch {
    return ''
  }
}

export class UpdateBridge {
  private readonly service: UpdateService
  private readonly installDirectory = dirname(process.execPath)
  private readonly stageRoot = join(
    process.env['LOCALAPPDATA'] ?? app.getPath('temp'),
    'StreamStudio-Updates'
  )
  private timers: NodeJS.Timeout[] = []

  public constructor(notify: (channel: string, payload: unknown) => void) {
    const managed = app.isPackaged && existsSync(join(this.installDirectory, InstallMarker))
    this.service = new UpdateService({
      baseUrl: resolveUpdateUrl(process.env['STREAMSTUDIO_UPDATE_URL']),
      currentVersion: app.getVersion(),
      publicKey: UpdatePublicKey,
      stageRoot: this.stageRoot,
      supported: managed,
      fetcher: (url, init) => fetch(url, init),
      readInstalled: () => {
        const text = readText(join(process.resourcesPath, 'components.json'))
        return text === null ? null : parseInstalledState(text)
      },
      onChange: (status) => {
        notify(BridgeChannels.UpdatesChanged, status)
      }
    })
  }

  public register(): void {
    const resultPath = join(this.stageRoot, ResultFileName)
    this.service.setLastResult(describeResult(readText(resultPath)))
    rmSync(resultPath, { force: true })
    ipcMain.handle(BridgeChannels.UpdatesGet, () => this.service.status())
    ipcMain.handle(BridgeChannels.UpdatesCheck, async () => {
      await this.service.check()
      return this.service.status()
    })
    ipcMain.handle(BridgeChannels.UpdatesApply, () => {
      const prepared = this.service.preparedUpdate()
      if (prepared === null) {
        throw new Error('There is no update ready to install')
      }
      launchApply({
        installDirectory: this.installDirectory,
        stageRoot: this.stageRoot,
        stageDirectory: prepared.stageDirectory,
        executable: process.execPath,
        processId: process.pid,
        version: prepared.version,
        arguments: process.argv.slice(1)
      })
      app.quit()
    })
    ipcMain.handle(BridgeChannels.UpdatesAutomatic, (_event, enabled: unknown) => {
      this.setAutomatic(enabled === true)
    })
  }

  private setAutomatic(enabled: boolean): void {
    this.dispose()
    if (!enabled || !this.service.status().supported) {
      return
    }
    this.timers.push(
      setTimeout(() => {
        void this.service.check()
        this.timers.push(
          setInterval(() => {
            void this.service.check()
          }, CheckIntervalMs)
        )
      }, FirstCheckDelayMs)
    )
  }

  public status(): UpdateStatus {
    return this.service.status()
  }

  public dispose(): void {
    for (const timer of this.timers) {
      clearTimeout(timer)
      clearInterval(timer)
    }
    this.timers = []
  }
}
