import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, dialog, ipcMain, shell } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { UpdateStatus, WhatsNew } from '@Common/UpdateContract'
import { launchApply, ResultFileName } from './ApplyUpdate'
import { CheckIntervalMs, FirstCheckDelayMs, InstallMarker, resolveUpdateUrl } from './UpdateConfig'
import { compareVersions, parseInstalledState } from './UpdateManifest'
import { UpdateProgressWindow } from './UpdateProgressWindow'
import { UpdatePublicKey } from './UpdatePublicKey'
import { UpdateService } from './UpdateService'
import { mt } from '../MainI18n'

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
      return mt('Updated to version {version}', { version: result.version ?? '' }).trim()
    }
    return result.message
      ? mt(
          'The last update could not be installed: {message}. The previous version was restored.',
          {
            message: result.message
          }
        )
      : mt('The last update could not be installed. The previous version was restored.')
  } catch {
    return ''
  }
}

const WhatsNewFile = 'whats-new.json'
const StartupCheckTimeoutMs = 4000
const MaximumDialogNotes = 1200

function isWhatsNew(value: unknown): value is WhatsNew {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as WhatsNew).version === 'string' &&
    typeof (value as WhatsNew).notes === 'string'
  )
}

export class UpdateBridge {
  private progress: UpdateProgressWindow | null = null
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
        this.progress?.progress(status.progress)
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
      if (!this.applyPrepared()) {
        throw new Error('There is no update ready to install')
      }
    })
    ipcMain.handle(BridgeChannels.UpdatesWhatsNew, () => this.readWhatsNew())
    ipcMain.handle(BridgeChannels.UpdatesWhatsNewDismiss, () => {
      rmSync(this.whatsNewPath(), { force: true })
    })
    ipcMain.handle(BridgeChannels.UpdatesAutomatic, (_event, enabled: unknown) => {
      this.setAutomatic(enabled === true)
    })
  }

  private whatsNewPath(): string {
    return join(app.getPath('userData'), WhatsNewFile)
  }

  private readWhatsNew(): WhatsNew | null {
    const text = readText(this.whatsNewPath())
    if (text === null) {
      return null
    }
    try {
      const parsed: unknown = JSON.parse(text)
      if (isWhatsNew(parsed) && compareVersions(parsed.version, app.getVersion()) === 0) {
        return parsed
      }
    } catch {
      void 0
    }
    rmSync(this.whatsNewPath(), { force: true })
    return null
  }

  private applyPrepared(): boolean {
    const prepared = this.service.preparedUpdate()
    if (prepared === null) {
      return false
    }
    try {
      mkdirSync(app.getPath('userData'), { recursive: true })
      writeFileSync(
        this.whatsNewPath(),
        JSON.stringify({ version: prepared.version, notes: this.service.status().notes })
      )
    } catch {
      void 0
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
    return true
  }

  public async promptAtStartup(): Promise<boolean> {
    if (!this.service.status().supported) {
      return false
    }
    const found = await this.service.available(StartupCheckTimeoutMs).catch(() => null)
    if (found === null) {
      return false
    }
    const notes = found.notes.trim().slice(0, MaximumDialogNotes)
    const canDownloadInstaller = found.reinstall && found.installerUrl.startsWith('https://')
    if (found.reinstall && !canDownloadInstaller) {
      return false
    }
    const answer = await dialog.showMessageBox({
      type: 'info',
      title: mt('StreamStudio update'),
      message: mt('Version {version} is available', { version: found.version }),
      detail: `${notes === '' ? '' : `${notes}\n\n`}${mt('Do you want to update to the new version now?')}`,
      buttons: [canDownloadInstaller ? mt('Download') : mt('Update'), mt('Later')],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (answer.response !== 0) {
      return false
    }
    if (canDownloadInstaller) {
      await shell.openExternal(found.installerUrl)
      app.quit()
      return true
    }
    const progress = new UpdateProgressWindow()
    this.progress = progress
    progress.show()
    await this.service.check()
    const status = this.service.status()
    if (status.phase === 'ready') {
      progress.message(mt('Installing the update'), mt('StreamStudio restarts in a moment.'))
      progress.progress(1)
      if (this.applyPrepared()) {
        return true
      }
    }
    progress.close()
    this.progress = null
    await dialog.showMessageBox({
      type: 'warning',
      title: mt('StreamStudio update'),
      message: mt('The update could not be downloaded'),
      detail: `${status.error === '' ? mt('Try again later from Settings, General.') : status.error}\n\n${mt('StreamStudio starts with the current version.')}`,
      buttons: [mt('OK')]
    })
    return false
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
