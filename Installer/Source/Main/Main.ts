import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { InstallerChannels } from '@Common/InstallerContract'
import type {
  InstallerState,
  InstallOptions,
  InstallProgress,
  UninstallOptions
} from '@Common/InstallerContract'
import { parseArguments } from './Arguments'
import { InstallEngine, nodeProbe } from './InstallEngine'
import { AppName, canRemoveInstall, checkInstallDirectory, defaultInstallDir } from './InstallPaths'
import type { Environment } from './InstallPaths'
import { processService, runCommand, shortcutService } from './Platform'
import { Registry } from './Registry'
import { locatePayload, zipExtractor } from './ZipExtractor'

process.noAsar = true

const options = parseArguments(process.argv.slice(1))

const profileFolder = join(
  app.getPath('temp'),
  options.mode === 'uninstall' ? 'StreamStudio-Uninstall' : 'StreamStudio-Setup'
)
app.setPath('userData', profileFolder)
app.setPath('sessionData', profileFolder)

const here = dirname(fileURLToPath(import.meta.url))

function environment(): Environment {
  return {
    localAppData: process.env['LOCALAPPDATA'] ?? join(app.getPath('home'), 'AppData', 'Local'),
    userProfile: app.getPath('home'),
    windir: process.env['WINDIR'] ?? 'C:\\Windows',
    programFiles: [process.env['ProgramFiles'] ?? '', process.env['ProgramFiles(x86)'] ?? '']
  }
}

function payloadPath(): string {
  const fromEnvironment = process.env['STREAMSTUDIO_PAYLOAD']
  if (fromEnvironment !== undefined && fromEnvironment !== '') {
    return fromEnvironment
  }
  const portable = process.env['PORTABLE_EXECUTABLE_FILE']
  if (portable !== undefined && locatePayload(portable) !== null) {
    return portable
  }
  return join(app.getAppPath(), 'Payload', 'payload.zip')
}

function log(line: string): void {
  if (options.logFile !== '') {
    appendFileSync(options.logFile, `${new Date().toISOString()} ${line}\n`)
  }
}

const registry = new Registry(runCommand)
let window: BrowserWindow | null = null
let installedTarget = ''
const deferredRemovals: string[] = [profileFolder]

function createEngine(): InstallEngine {
  return new InstallEngine({
    environment: environment(),
    appData: app.getPath('appData'),
    payloadPath: payloadPath(),
    version: app.getVersion(),
    registry,
    shortcuts: shortcutService,
    processes: processService,
    extract: zipExtractor
  })
}

async function existingInstall(): Promise<InstallerState['existing']> {
  const found = await registry.readInstall()
  if (found !== null && canRemoveInstall(found.dir, nodeProbe)) {
    return found
  }
  return null
}

function ownInstallDir(): string {
  const candidate = dirname(process.execPath)
  return canRemoveInstall(candidate, nodeProbe) ? candidate : ''
}

async function buildState(): Promise<InstallerState> {
  const payload = payloadPath()
  const location = locatePayload(payload)
  const payloadAvailable = location !== null
  const existing = await existingInstall()
  return {
    mode: options.mode,
    appName: AppName,
    version: app.getVersion(),
    defaultDir: existing?.dir ?? defaultInstallDir(environment()),
    existing,
    payloadAvailable,
    payloadMegabytes: location === null ? 0 : Math.round(location.length / 1024 / 1024)
  }
}

function sendProgress(progress: InstallProgress): void {
  log(`${progress.phase} ${progress.fraction.toFixed(2)} ${progress.detail}`)
  window?.webContents.send(InstallerChannels.Progress, progress)
}

function scheduleCleanup(): void {
  const paths = deferredRemovals.filter((path) => path !== '')
  if (paths.length === 0) {
    return
  }
  const quoted = paths.map((path) => `'${path.replaceAll("'", "''")}'`).join(',')
  const command = `Start-Sleep -Seconds 3; foreach ($p in @(${quoted})) { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction SilentlyContinue }`
  spawn(
    'cmd.exe',
    [
      '/c',
      'start',
      '""',
      '/b',
      'powershell.exe',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      command
    ],
    { detached: true, stdio: 'ignore', windowsHide: true }
  ).unref()
  deferredRemovals.length = 0
}

async function runInstall(chosen: InstallOptions): Promise<void> {
  installedTarget = await createEngine().install(chosen, sendProgress)
}

async function runUninstall(chosen: UninstallOptions): Promise<void> {
  const existing = await existingInstall()
  const dir = existing?.dir ?? ownInstallDir()
  if (dir === '') {
    throw new Error('StreamStudio is not installed.')
  }
  const own = process.execPath.toLowerCase().startsWith(dir.toLowerCase()) ? process.execPath : ''
  deferredRemovals.push(...(await createEngine().uninstall(dir, chosen, sendProgress, own)))
}

function launchInstalled(): void {
  if (installedTarget !== '') {
    spawn(installedTarget, [], { detached: true, stdio: 'ignore' }).unref()
  }
}

function registerBridge(): void {
  ipcMain.handle(InstallerChannels.GetState, () => buildState())
  ipcMain.handle(InstallerChannels.ChooseDirectory, async (_event, current: unknown) => {
    if (window === null) {
      return null
    }
    const result = await dialog.showOpenDialog(window, {
      properties: ['openDirectory', 'createDirectory'],
      ...(typeof current === 'string' ? { defaultPath: current } : {})
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  ipcMain.handle(InstallerChannels.CheckDirectory, (_event, dir: unknown) =>
    checkInstallDirectory(typeof dir === 'string' ? dir : '', environment(), nodeProbe)
  )
  ipcMain.handle(InstallerChannels.Install, async (_event, chosen: InstallOptions) => {
    try {
      await runInstall(chosen)
    } catch (error) {
      sendProgress({
        phase: 'error',
        fraction: 0,
        detail: error instanceof Error ? error.message : 'The installation failed'
      })
      throw error
    }
  })
  ipcMain.handle(InstallerChannels.Uninstall, async (_event, chosen: UninstallOptions) => {
    try {
      await runUninstall(chosen)
    } catch (error) {
      sendProgress({
        phase: 'error',
        fraction: 0,
        detail: error instanceof Error ? error.message : 'The removal failed'
      })
      throw error
    }
  })
  ipcMain.handle(InstallerChannels.Launch, () => {
    launchInstalled()
  })
  ipcMain.handle(InstallerChannels.Close, () => {
    window?.close()
  })
  ipcMain.handle(InstallerChannels.Minimize, () => {
    window?.minimize()
  })
}

async function openWindow(): Promise<void> {
  window = new BrowserWindow({
    width: 760,
    height: 480,
    resizable: false,
    maximizable: false,
    frame: false,
    show: false,
    backgroundColor: '#0a0b0c',
    title: `${AppName} Setup`,
    icon: join(here, '..', 'Assets', 'Icon.ico'),
    webPreferences: {
      preload: join(here, 'Preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.removeMenu()
  window.once('ready-to-show', () => {
    window?.show()
  })
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const renderer = join(here, '..', 'Renderer')
  const names = ['index.html', 'Index.html']
  let lastError: unknown = null
  for (const name of names) {
    try {
      await window.loadFile(join(renderer, name))
      return
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

async function runSilent(): Promise<number> {
  try {
    if (options.mode === 'uninstall') {
      await runUninstall({ removeUserData: options.removeUserData })
    } else {
      const dir = options.dir === '' ? defaultInstallDir(environment()) : options.dir
      await runInstall({
        dir,
        desktopShortcut: options.desktopShortcut,
        startMenuShortcut: options.startMenuShortcut,
        launchAfter: false
      })
      if (options.launchAfter) {
        launchInstalled()
      }
    }
    log('result ok')
    scheduleCleanup()
    return 0
  } catch (error) {
    log(`result failed ${error instanceof Error ? error.message : String(error)}`)
    scheduleCleanup()
    return 1
  }
}

async function main(): Promise<void> {
  if (options.mode === 'install' && !options.silent && !app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  app.on('window-all-closed', () => {
    scheduleCleanup()
    app.quit()
  })
  await app.whenReady()
  if (options.silent) {
    app.exit(await runSilent())
    return
  }
  registerBridge()
  await openWindow()
}

main().catch((error: unknown) => {
  log(`fatal ${error instanceof Error ? error.message : String(error)}`)
  app.exit(1)
})
