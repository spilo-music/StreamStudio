import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, session } from 'electron'
import { BackendEndpointFactory } from './BackendEndpointFactory'
import { BackendSupervisor } from './BackendSupervisor'
import { BridgeRegistrar } from './BridgeRegistrar'
import { ChildProcessLauncher } from './ChildProcessLauncher'
import { ExponentialBackoffPolicy } from './ExponentialBackoffPolicy'
import { loadMainLanguage } from './MainI18n'
import { MainWindow } from './MainWindow'
import { UpdateBridge } from './Updates/UpdateBridge'
import { WebSocketBackendClient } from './WebSocketBackendClient'

export class DesktopApplication {
  private supervisor: BackendSupervisor | null = null
  private window: MainWindow | null = null
  private registrar: BridgeRegistrar | null = null
  private shuttingDown = false

  public async run(): Promise<void> {
    if (!app.requestSingleInstanceLock()) {
      app.quit()
      return
    }
    app.on('second-instance', () => {
      this.window?.focus()
    })
    app.on('window-all-closed', () => {
      app.quit()
    })
    app.on('before-quit', (event) => {
      this.handleBeforeQuit(event)
    })

    loadMainLanguage(join(app.getPath('userData'), 'language.json'))
    await app.whenReady()
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, decide) => {
      decide(false)
    })
    session.defaultSession.setPermissionCheckHandler(() => false)
    app.on('web-contents-created', (_event, contents) => {
      contents.on('will-attach-webview', (event) => {
        event.preventDefault()
      })
    })
    const updates = new UpdateBridge((channel, payload) => {
      this.window?.send(channel, payload)
    })
    if (await updates.promptAtStartup()) {
      return
    }
    await this.startServices(updates)
  }

  private async startServices(updates: UpdateBridge): Promise<void> {
    const descriptor = await new BackendEndpointFactory().create()
    const supervisor = new BackendSupervisor(
      {
        executable: this.resolveBackendExecutable(),
        endpointUrl: descriptor.url,
        port: descriptor.port,
        framePort: descriptor.framePort,
        token: descriptor.token,
        logDirectory: app.getPath('logs'),
        dataDirectory: app.getPath('userData'),
        parentProcessId: process.pid,
        startupTimeoutMs: 20000,
        healthIntervalMs: 3000,
        startupPollMs: 150,
        healthTimeoutMs: 2000,
        healthFailureLimit: 3,
        shutdownGraceMs: 5000,
        stableUptimeMs: 30000
      },
      new ChildProcessLauncher(),
      new WebSocketBackendClient(),
      new ExponentialBackoffPolicy(500, 15000)
    )
    const window = new MainWindow(join(app.getAppPath(), 'Dist', 'Preload', 'Preload.cjs'), {
      devServerUrl: process.env['VITE_DEV_SERVER_URL'],
      indexFile: this.findIndexFile()
    })
    this.supervisor = supervisor
    this.window = window

    this.registrar = new BridgeRegistrar(
      { url: descriptor.url, frameUrl: descriptor.frameUrl },
      supervisor,
      window,
      updates
    )
    this.registrar.register()
    supervisor.start()
    await window.open()
  }

  private findIndexFile(): string {
    const directory = join(app.getAppPath(), 'Dist', 'Renderer')
    const found = ['Index.html', 'index.html'].find((name) => existsSync(join(directory, name)))
    return join(directory, found ?? 'Index.html')
  }

  private resolveBackendExecutable(): string {
    const directory = app.isPackaged
      ? join(process.resourcesPath, 'Backend')
      : join(app.getAppPath(), 'Resources', 'Backend')
    return join(directory, 'bin', '64bit', 'StreamStudioBackend.exe')
  }

  private handleBeforeQuit(event: Electron.Event): void {
    if (this.shuttingDown || this.supervisor === null) {
      return
    }
    event.preventDefault()
    this.shuttingDown = true
    void Promise.all([this.supervisor.stop(), this.registrar?.dispose()]).finally(() => {
      app.quit()
    })
  }
}
