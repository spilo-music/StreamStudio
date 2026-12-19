import type { Unsubscribe } from '@Common/BridgeContract'
import type { IBackendClient } from './IBackendClient'
import type { IBackoffPolicy } from './IBackoffPolicy'
import type { IProcessLauncher, ManagedProcess } from './IProcessLauncher'

export type SupervisorState = 'Stopped' | 'Starting' | 'Running' | 'Restarting' | 'Failed'

export interface SupervisorStatus {
  state: SupervisorState
  restartCount: number
  lastExitCode: number | null
}

export interface SupervisorOptions {
  executable: string
  endpointUrl: string
  port: number
  framePort: number
  token: string
  logDirectory: string
  dataDirectory: string
  parentProcessId: number
  startupTimeoutMs: number
  healthIntervalMs: number
  startupPollMs: number
  healthTimeoutMs: number
  healthFailureLimit: number
  shutdownGraceMs: number
  stableUptimeMs: number
  maxConsecutiveFailures?: number
}

const DefaultMaxConsecutiveFailures = 5

type StatusListener = (status: SupervisorStatus) => void

export class BackendSupervisor {
  private readonly listeners = new Set<StatusListener>()
  private status: SupervisorStatus = { state: 'Stopped', restartCount: 0, lastExitCode: null }
  private running = false
  private child: ManagedProcess | null = null
  private loop: Promise<void> | null = null
  private readonly sleepers = new Set<() => void>()
  private consecutiveFailures = 0
  private readonly maxConsecutiveFailures: number

  private get isActive(): boolean {
    return this.running
  }

  public constructor(
    private readonly options: SupervisorOptions,
    private readonly launcher: IProcessLauncher,
    private readonly client: IBackendClient,
    private readonly backoff: IBackoffPolicy
  ) {
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? DefaultMaxConsecutiveFailures
  }

  public processId(): number | null {
    return this.child?.pid ?? null
  }

  public getStatus(): SupervisorStatus {
    return this.status
  }

  public onStatus(listener: StatusListener): Unsubscribe {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  public start(): void {
    if (this.running) {
      return
    }
    this.running = true
    this.loop = this.runLoop()
  }

  public async stop(): Promise<void> {
    if (!this.running) {
      return
    }
    this.running = false
    for (const wakeSleeper of [...this.sleepers]) {
      wakeSleeper()
    }
    const child = this.child
    if (child !== null) {
      const exited = new Promise<void>((resolve) => {
        child.onExit(() => {
          resolve()
        })
      })
      await this.client.requestShutdown(this.options.endpointUrl, this.options.healthTimeoutMs)
      const stoppedInTime = await Promise.race([
        exited.then(() => true),
        this.delay(this.options.shutdownGraceMs).then(() => false)
      ])
      if (!stoppedInTime) {
        child.kill()
      }
    }
    await this.loop
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      const exitCode = await this.runOnce()
      if (!this.isActive) {
        break
      }
      if (this.consecutiveFailures >= this.maxConsecutiveFailures) {
        this.publish({ state: 'Failed', lastExitCode: exitCode })
        return
      }
      this.publish({
        state: 'Restarting',
        restartCount: this.status.restartCount + 1,
        lastExitCode: exitCode
      })
      await this.delay(this.backoff.nextDelayMs())
    }
    this.publish({ state: 'Stopped' })
  }

  private async runOnce(): Promise<number | null> {
    this.publish({ state: 'Starting' })
    const child = this.launcher.launch({
      executable: this.options.executable,
      args: [
        '--port',
        String(this.options.port),
        '--frame-port',
        String(this.options.framePort),
        '--parent-pid',
        String(this.options.parentProcessId),
        '--log-dir',
        this.options.logDirectory,
        '--data-dir',
        this.options.dataDirectory
      ],
      environment: { STREAMSTUDIO_TOKEN: this.options.token }
    })
    this.child = child
    let exitCode: number | null | undefined
    const exited = new Promise<number | null>((resolve) => {
      child.onExit((code) => {
        exitCode = code
        resolve(code)
      })
    })
    const hasExited = (): boolean => exitCode !== undefined

    const healthy = await this.waitUntilHealthy(hasExited)
    let stable = false
    if (healthy && this.running) {
      const runningSince = Date.now()
      this.publish({ state: 'Running' })
      await this.monitor(child, hasExited)
      stable = Date.now() - runningSince >= this.options.stableUptimeMs
      if (stable) {
        this.backoff.reset()
      }
    } else if (!hasExited()) {
      child.kill()
    }
    this.consecutiveFailures = stable ? 0 : this.consecutiveFailures + 1
    const code = await exited
    this.child = null
    return code
  }

  private async waitUntilHealthy(hasExited: () => boolean): Promise<boolean> {
    const deadline = Date.now() + this.options.startupTimeoutMs
    while (this.running && !hasExited() && Date.now() < deadline) {
      if (await this.client.ping(this.options.endpointUrl, this.options.healthTimeoutMs)) {
        return true
      }
      await this.delay(this.options.startupPollMs)
    }
    return false
  }

  private async monitor(child: ManagedProcess, hasExited: () => boolean): Promise<void> {
    let failures = 0
    while (this.running && !hasExited()) {
      await this.delay(this.options.healthIntervalMs)
      if (!this.isActive || hasExited()) {
        return
      }
      const healthy = await this.client.ping(this.options.endpointUrl, this.options.healthTimeoutMs)
      failures = healthy ? 0 : failures + 1
      if (failures >= this.options.healthFailureLimit) {
        child.kill()
        return
      }
    }
  }

  private delay(milliseconds: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        this.sleepers.delete(done)
        resolve()
      }
      const timer = setTimeout(done, milliseconds)
      this.sleepers.add(done)
    })
  }

  private publish(change: {
    state: SupervisorState
    restartCount?: number
    lastExitCode?: number | null
  }): void {
    this.status = {
      state: change.state,
      restartCount: change.restartCount ?? this.status.restartCount,
      lastExitCode:
        change.lastExitCode === undefined ? this.status.lastExitCode : change.lastExitCode
    }
    for (const listener of this.listeners) {
      listener(this.status)
    }
  }
}
