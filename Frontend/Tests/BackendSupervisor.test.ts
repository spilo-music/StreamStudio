import { describe, expect, test } from 'bun:test'
import { BackendSupervisor } from '../Source/Main/BackendSupervisor'
import type { SupervisorOptions } from '../Source/Main/BackendSupervisor'
import type { IBackendClient } from '../Source/Main/IBackendClient'
import type {
  IProcessLauncher,
  LaunchSpecification,
  ManagedProcess
} from '../Source/Main/IProcessLauncher'

class FakeProcess implements ManagedProcess {
  public killed = false
  private readonly listeners: Array<(exitCode: number | null) => void> = []

  public onExit(listener: (exitCode: number | null) => void): void {
    this.listeners.push(listener)
  }

  public kill(): void {
    this.killed = true
    this.exit(1)
  }

  public exit(code: number | null): void {
    for (const listener of this.listeners) {
      listener(code)
    }
  }
}

class FakeLauncher implements IProcessLauncher {
  public readonly processes: FakeProcess[] = []
  public readonly specifications: LaunchSpecification[] = []

  public launch(specification: LaunchSpecification): ManagedProcess {
    const process = new FakeProcess()
    this.processes.push(process)
    this.specifications.push(specification)
    return process
  }
}

class FakeClient implements IBackendClient {
  public healthy = true
  public shutdownRequests = 0

  public constructor(private readonly launcher: FakeLauncher) {}

  public ping(): Promise<boolean> {
    return Promise.resolve(this.healthy)
  }

  public requestShutdown(): Promise<boolean> {
    this.shutdownRequests += 1
    this.launcher.processes.at(-1)?.exit(0)
    return Promise.resolve(true)
  }
}

const options: SupervisorOptions = {
  executable: 'backend.exe',
  endpointUrl: 'ws://test',
  port: 1234,
  framePort: 1235,
  token: 'secret',
  logDirectory: 'logs',
  dataDirectory: 'data',
  parentProcessId: 99,
  startupTimeoutMs: 200,
  healthIntervalMs: 5,
  startupPollMs: 5,
  healthTimeoutMs: 20,
  healthFailureLimit: 2,
  shutdownGraceMs: 100,
  stableUptimeMs: 1000
}

const noDelay = { nextDelayMs: (): number => 5, reset: (): void => undefined }
const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

describe('BackendSupervisor', () => {
  test('passes ports, token and parent pid to the backend', async () => {
    const launcher = new FakeLauncher()
    const supervisor = new BackendSupervisor(options, launcher, new FakeClient(launcher), noDelay)
    supervisor.start()
    await wait(30)
    expect(launcher.specifications[0]?.environment).toEqual({ STREAMSTUDIO_TOKEN: 'secret' })
    expect(launcher.specifications[0]?.args).toEqual([
      '--port',
      '1234',
      '--frame-port',
      '1235',
      '--parent-pid',
      '99',
      '--log-dir',
      'logs',
      '--data-dir',
      'data'
    ])
    await supervisor.stop()
  })

  test('reaches Running once the backend answers health checks', async () => {
    const launcher = new FakeLauncher()
    const supervisor = new BackendSupervisor(options, launcher, new FakeClient(launcher), noDelay)
    supervisor.start()
    await wait(30)
    expect(supervisor.getStatus().state).toBe('Running')
    await supervisor.stop()
    expect(supervisor.getStatus().state).toBe('Stopped')
  })

  test('restarts the backend after it crashes', async () => {
    const launcher = new FakeLauncher()
    const supervisor = new BackendSupervisor(options, launcher, new FakeClient(launcher), noDelay)
    supervisor.start()
    await wait(30)
    launcher.processes[0]?.exit(3)
    await wait(60)
    expect(launcher.processes.length).toBe(2)
    expect(supervisor.getStatus().restartCount).toBe(1)
    expect(supervisor.getStatus().lastExitCode).toBe(3)
    await supervisor.stop()
  })

  test('kills and restarts a backend that stops answering health checks', async () => {
    const launcher = new FakeLauncher()
    const client = new FakeClient(launcher)
    const supervisor = new BackendSupervisor(options, launcher, client, noDelay)
    supervisor.start()
    await wait(30)
    client.healthy = false
    await wait(80)
    expect(launcher.processes[0]?.killed).toBe(true)
    client.healthy = true
    await wait(60)
    expect(launcher.processes.length).toBeGreaterThanOrEqual(2)
    await supervisor.stop()
  })

  test('gives up and reports Failed after repeated crashes with no stable run', async () => {
    const launcher = new FakeLauncher()
    const supervisor = new BackendSupervisor(
      { ...options, maxConsecutiveFailures: 2 },
      launcher,
      new FakeClient(launcher),
      noDelay
    )
    supervisor.start()
    await wait(30)
    launcher.processes[0]?.exit(1)
    await wait(30)
    launcher.processes[1]?.exit(1)
    await wait(30)
    expect(supervisor.getStatus().state).toBe('Failed')
    const processCountAtFailure = launcher.processes.length
    await wait(60)
    expect(launcher.processes.length).toBe(processCountAtFailure)
  })

  test('requests a graceful shutdown on stop', async () => {
    const launcher = new FakeLauncher()
    const client = new FakeClient(launcher)
    const supervisor = new BackendSupervisor(options, launcher, client, noDelay)
    supervisor.start()
    await wait(30)
    await supervisor.stop()
    expect(client.shutdownRequests).toBe(1)
    expect(launcher.processes[0]?.killed).toBe(false)
  })
})
