import { existsSync, readFileSync } from 'node:fs'
import { arch, cpus, homedir, release, totalmem, version as osVersion } from 'node:os'
import { dirname, join } from 'node:path'
import { app, clipboard, ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { SupervisorStatus } from '@Common/BridgeContract'
import type { UpdateStatus } from '@Common/UpdateContract'
import { InstallMarker } from '../Updates/UpdateConfig'
import { buildReport, lastLines } from './Report'

const LogLines = 80

export class DiagnosticsBridge {
  public constructor(
    private readonly supervisorStatus: () => SupervisorStatus,
    private readonly updateStatus: () => UpdateStatus
  ) {}

  public register(): void {
    ipcMain.handle(BridgeChannels.DiagnosticsCopy, async () => {
      const report = this.collect()
      await clipboard.writeText(report)
      return report.split('\n').length
    })
  }

  private readLog(): string {
    try {
      return readFileSync(join(app.getPath('logs'), 'Backend.log'), 'utf8')
    } catch {
      return ''
    }
  }

  private collect(): string {
    const installDirectory = dirname(process.execPath)
    const managed = app.isPackaged && existsSync(join(installDirectory, InstallMarker))
    const updates = this.updateStatus()
    const backend = this.supervisorStatus()
    const processors = cpus()
    return buildReport({
      generatedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      versions: {
        Electron: process.versions.electron,
        Chrome: process.versions.chrome,
        Node: process.versions.node,
        Packaged: String(app.isPackaged)
      },
      system: {
        Windows: `${osVersion()} (${release()})`,
        Architecture: arch(),
        Processor: processors[0]?.model ?? 'unknown',
        Threads: String(processors.length),
        Memory: `${String(Math.round(totalmem() / 1024 ** 3))} GB`
      },
      install: managed ? `Installed copy in ${installDirectory}` : 'Not an installed copy',
      updates: `${updates.phase}, current ${updates.currentVersion}, available ${updates.availableVersion || 'none'}${updates.error === '' ? '' : `, error: ${updates.error}`}${updates.lastResult === '' ? '' : `, last result: ${updates.lastResult}`}`,
      backend: `${backend.state}, restarts ${String(backend.restartCount)}, last exit code ${String(backend.lastExitCode)}`,
      logTail: lastLines(this.readLog(), LogLines),
      homeDirectory: homedir()
    })
  }
}
