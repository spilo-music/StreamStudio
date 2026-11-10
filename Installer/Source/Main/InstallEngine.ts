import { existsSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { InstallOptions, InstallProgress, UninstallOptions } from '@Common/InstallerContract'
import {
  AppExecutable,
  AppName,
  backupDir,
  canRemoveInstall,
  checkInstallDirectory,
  MarkerFile,
  stagingDir,
  UserDataFolders
} from './InstallPaths'
import type { Environment, FileSystemProbe } from './InstallPaths'
import type { Registry } from './Registry'

const UpdateFolder = 'StreamStudio-Updates'

export interface ShortcutService {
  create(shortcutPath: string, target: string, description: string): void
  remove(shortcutPath: string): void
}

export interface ProcessService {
  stopApp(dir: string): Promise<void>
}

export type Extractor = (
  archive: string,
  target: string,
  onProgress: (fraction: number, detail: string) => void
) => Promise<void>

export interface EngineDependencies {
  environment: Environment
  appData: string
  payloadPath: string
  version: string
  registry: Registry
  shortcuts: ShortcutService
  processes: ProcessService
  extract: Extractor
}

export type ProgressReporter = (progress: InstallProgress) => void

export const nodeProbe: FileSystemProbe = {
  exists: (path) => existsSync(path),
  isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
  list: (path) => readdirSync(path)
}

const ShortcutName = `${AppName}.lnk`

async function directorySize(dir: string): Promise<number> {
  let total = 0
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) {
      total += (await stat(join(entry.parentPath, entry.name))).size
    }
  }
  return total
}

export class InstallEngine {
  public constructor(private readonly deps: EngineDependencies) {}

  private desktopShortcut(): string {
    return join(this.deps.environment.userProfile, 'Desktop', ShortcutName)
  }

  private startMenuShortcut(): string {
    return join(this.deps.appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', ShortcutName)
  }

  public async install(options: InstallOptions, report: ProgressReporter): Promise<string> {
    const check = checkInstallDirectory(options.dir, this.deps.environment, nodeProbe)
    if (!check.ok) {
      throw new Error(check.message)
    }
    const dir = check.resolved
    if (!existsSync(this.deps.payloadPath)) {
      throw new Error('The installer is missing its program files.')
    }
    const staging = stagingDir(dir)
    const backup = backupDir(dir)
    report({ phase: 'preparing', fraction: 0, detail: 'Getting ready' })
    await this.deps.processes.stopApp(dir)
    await rm(staging, { recursive: true, force: true })
    await rm(backup, { recursive: true, force: true })
    await mkdir(staging, { recursive: true })

    try {
      await this.deps.extract(this.deps.payloadPath, staging, (fraction, detail) => {
        report({ phase: 'extracting', fraction: fraction * 0.9, detail })
      })
      if (!existsSync(join(staging, AppExecutable))) {
        throw new Error('The program files are incomplete.')
      }
      await writeFile(
        join(staging, MarkerFile),
        JSON.stringify({
          app: AppName,
          version: this.deps.version,
          installedAt: new Date().toISOString()
        })
      )
    } catch (error) {
      await rm(staging, { recursive: true, force: true })
      throw error
    }

    report({ phase: 'finishing', fraction: 0.92, detail: 'Putting files in place' })
    const hadPrevious = existsSync(dir)
    try {
      if (hadPrevious) {
        await rename(dir, backup)
      }
      await rename(staging, dir)
    } catch (error) {
      if (hadPrevious && !existsSync(dir) && existsSync(backup)) {
        await rename(backup, dir)
      }
      await rm(staging, { recursive: true, force: true })
      throw error
    }
    await rm(backup, { recursive: true, force: true })

    report({ phase: 'finishing', fraction: 0.95, detail: 'Creating shortcuts' })
    const target = join(dir, AppExecutable)
    this.setShortcut(options.desktopShortcut, this.desktopShortcut(), target)
    this.setShortcut(options.startMenuShortcut, this.startMenuShortcut(), target)

    report({ phase: 'finishing', fraction: 0.98, detail: 'Registering with Windows' })
    await this.deps.registry.register({
      dir,
      version: this.deps.version,
      sizeKilobytes: Math.round((await directorySize(dir)) / 1024)
    })
    report({ phase: 'done', fraction: 1, detail: 'Finished' })
    return target
  }

  private setShortcut(enabled: boolean, path: string, target: string): void {
    if (enabled) {
      this.deps.shortcuts.create(path, target, AppName)
    } else {
      this.deps.shortcuts.remove(path)
    }
  }

  public async uninstall(
    dir: string,
    options: UninstallOptions,
    report: ProgressReporter,
    keepFile = ''
  ): Promise<string[]> {
    if (!canRemoveInstall(dir, nodeProbe)) {
      throw new Error('This folder was not installed by StreamStudio, so it will not be removed.')
    }
    report({ phase: 'removing', fraction: 0.05, detail: 'Closing StreamStudio' })
    await this.deps.processes.stopApp(dir)
    report({ phase: 'removing', fraction: 0.2, detail: 'Removing shortcuts' })
    this.deps.shortcuts.remove(this.desktopShortcut())
    this.deps.shortcuts.remove(this.startMenuShortcut())
    report({ phase: 'removing', fraction: 0.35, detail: 'Removing program files' })
    const entries = await readdir(dir)
    const deferred: string[] = []
    let leftover = false
    for (const [index, entry] of entries.entries()) {
      const path = join(dir, entry)
      if (keepFile !== '' && path.toLowerCase() === keepFile.toLowerCase()) {
        leftover = true
        continue
      }
      try {
        await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      } catch {
        leftover = true
      }
      report({
        phase: 'removing',
        fraction: 0.35 + 0.5 * ((index + 1) / entries.length),
        detail: 'Removing program files'
      })
    }
    await rm(join(dirname(this.deps.appData), 'Local', UpdateFolder), {
      recursive: true,
      force: true
    }).catch(() => undefined)
    if (options.removeUserData) {
      report({ phase: 'removing', fraction: 0.9, detail: 'Removing settings and accounts' })
      for (const folder of UserDataFolders) {
        const path = join(this.deps.appData, folder)
        try {
          await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
        } catch {
          deferred.push(path)
        }
      }
    }
    await this.deps.registry.unregister()
    if (leftover) {
      deferred.push(dir)
    } else {
      await rm(dir, { recursive: true, force: true })
    }
    report({ phase: 'done', fraction: 1, detail: 'Finished' })
    return deferred
  }
}
