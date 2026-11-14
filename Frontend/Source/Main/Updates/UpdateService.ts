import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UpdateStatus } from '@Common/UpdateContract'
import { verifyManifest } from './UpdateSignature'
import {
  compareVersions,
  componentsToDownload,
  needsFullInstall,
  parseManifest,
  stateAfter
} from './UpdateManifest'
import type { InstalledState, UpdateComponent, UpdateManifest } from './UpdateManifest'

const MaximumManifestBytes = 256 * 1024
const ManifestTimeoutMs = 15_000
const IdleTimeoutMs = 30_000

export interface UpdateServiceOptions {
  baseUrl: string
  currentVersion: string
  publicKey: string
  stageRoot: string
  supported: boolean
  fetcher: (url: string, init?: RequestInit) => Promise<Response>
  readInstalled: () => InstalledState | null
  onChange: (status: UpdateStatus) => void
  now?: () => number
}

export interface AvailableUpdate {
  version: string
  notes: string
  installerUrl: string
  reinstall: boolean
}

export interface PreparedUpdate {
  version: string
  stageDirectory: string
}

export class UpdateService {
  private current: UpdateStatus
  private prepared: PreparedUpdate | null = null
  private busy = false

  public constructor(private readonly options: UpdateServiceOptions) {
    this.current = {
      supported: options.supported,
      phase: 'idle',
      currentVersion: options.currentVersion,
      availableVersion: '',
      notes: '',
      progress: 0,
      error: '',
      installerUrl: '',
      lastCheckedAt: 0,
      lastResult: ''
    }
  }

  public status(): UpdateStatus {
    return { ...this.current }
  }

  public preparedUpdate(): PreparedUpdate | null {
    return this.current.phase === 'ready' ? this.prepared : null
  }

  public setLastResult(message: string): void {
    this.update({ lastResult: message })
  }

  public async available(timeoutMs: number): Promise<AvailableUpdate | null> {
    if (!this.current.supported || this.busy) {
      return null
    }
    const manifest = await this.fetchManifest(timeoutMs)
    if (compareVersions(manifest.version, this.options.currentVersion) <= 0) {
      return null
    }
    const installed = this.options.readInstalled()
    const reinstall = needsFullInstall(manifest, installed)
    if (!reinstall && componentsToDownload(manifest, installed).length === 0) {
      return null
    }
    return {
      version: manifest.version,
      notes: manifest.notes,
      installerUrl: manifest.installerUrl,
      reinstall
    }
  }

  public async check(): Promise<void> {
    if (!this.current.supported || this.busy || this.current.phase === 'ready') {
      return
    }
    this.busy = true
    this.update({ phase: 'checking', error: '', progress: 0 })
    try {
      const manifest = await this.fetchManifest()
      const checkedAt = (this.options.now ?? Date.now)()
      if (compareVersions(manifest.version, this.options.currentVersion) <= 0) {
        this.update({ phase: 'idle', availableVersion: '', notes: '', lastCheckedAt: checkedAt })
        return
      }
      const installed = this.options.readInstalled()
      if (needsFullInstall(manifest, installed)) {
        this.update({
          phase: 'reinstall',
          availableVersion: manifest.version,
          notes: manifest.notes,
          installerUrl: manifest.installerUrl,
          lastCheckedAt: checkedAt
        })
        return
      }
      const needed = componentsToDownload(manifest, installed)
      if (needed.length === 0) {
        this.update({ phase: 'idle', availableVersion: '', notes: '', lastCheckedAt: checkedAt })
        return
      }
      this.update({
        phase: 'downloading',
        availableVersion: manifest.version,
        notes: manifest.notes,
        installerUrl: manifest.installerUrl,
        lastCheckedAt: checkedAt
      })
      const stageDirectory = await this.download(manifest, needed, installed)
      this.prepared = { version: manifest.version, stageDirectory }
      this.update({ phase: 'ready', progress: 1 })
    } catch (error) {
      this.update({
        phase: 'error',
        error: error instanceof Error ? error.message : 'The update check failed',
        lastCheckedAt: (this.options.now ?? Date.now)()
      })
    } finally {
      this.busy = false
    }
  }

  private update(change: Partial<UpdateStatus>): void {
    this.current = { ...this.current, ...change }
    this.options.onChange(this.status())
  }

  private async fetchManifest(timeoutMs = ManifestTimeoutMs): Promise<UpdateManifest> {
    const manifestBytes = await this.fetchSmall('latest.json', timeoutMs)
    const signature = (await this.fetchSmall('latest.json.sig', timeoutMs)).toString('utf8')
    if (!verifyManifest(manifestBytes, signature, this.options.publicKey)) {
      throw new Error('The update could not be verified and was ignored')
    }
    return parseManifest(manifestBytes.toString('utf8'))
  }

  private async fetchSmall(name: string, timeoutMs: number): Promise<Buffer> {
    const response = await this.options.fetcher(new URL(name, this.options.baseUrl).href, {
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!response.ok) {
      throw new Error(`The update server answered ${String(response.status)}`)
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0 || bytes.length > MaximumManifestBytes) {
      throw new Error('The update server sent an unexpected answer')
    }
    return bytes
  }

  private async download(
    manifest: UpdateManifest,
    needed: UpdateComponent[],
    installed: InstalledState | null
  ): Promise<string> {
    const stageDirectory = join(this.options.stageRoot, manifest.version)
    await rm(this.options.stageRoot, { recursive: true, force: true }).catch(() => undefined)
    await mkdir(stageDirectory, { recursive: true })
    const total = needed.reduce((sum, component) => sum + component.size, 0)
    let done = 0
    for (const component of needed) {
      await this.fetchComponent(component, join(stageDirectory, component.file), (bytes) => {
        this.update({ progress: Math.min(0.99, (done + bytes) / total) })
      })
      done += component.size
    }
    await writeFile(
      join(stageDirectory, 'plan.json'),
      JSON.stringify({
        version: manifest.version,
        components: needed.map((component) => ({
          file: component.file,
          replace: component.replace,
          size: component.size,
          sha512: component.sha512
        }))
      })
    )
    await writeFile(
      join(stageDirectory, 'state.json'),
      JSON.stringify(stateAfter(manifest, installed))
    )
    return stageDirectory
  }

  private async fetchComponent(
    component: UpdateComponent,
    target: string,
    progress: (bytes: number) => void
  ): Promise<void> {
    const controller = new AbortController()
    let idle = setTimeout(() => {
      controller.abort()
    }, IdleTimeoutMs)
    const partial = `${target}.part`
    try {
      const response = await this.options.fetcher(
        new URL(component.file, this.options.baseUrl).href,
        { signal: controller.signal }
      )
      if (!response.ok || response.body === null) {
        throw new Error(`The update server answered ${String(response.status)}`)
      }
      const hash = createHash('sha512')
      const output = createWriteStream(partial)
      const failed = new Promise<never>((_resolve, reject) => {
        output.on('error', reject)
      })
      let received = 0
      const reader = response.body.getReader()
      const pump = async (): Promise<void> => {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) {
            return
          }
          clearTimeout(idle)
          idle = setTimeout(() => {
            controller.abort()
          }, IdleTimeoutMs)
          received += value.length
          if (received > component.size) {
            throw new Error(`The ${component.name} update is larger than announced`)
          }
          hash.update(value)
          if (!output.write(value)) {
            await new Promise<void>((resolvePromise) => output.once('drain', resolvePromise))
          }
          progress(received)
        }
      }
      try {
        await Promise.race([pump(), failed])
      } finally {
        await new Promise<void>((resolvePromise) => output.end(resolvePromise))
      }
      if (received !== component.size || hash.digest('hex') !== component.sha512) {
        throw new Error(`The ${component.name} update did not pass the integrity check`)
      }
      await rename(partial, target)
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined)
      if (controller.signal.aborted) {
        throw new Error('The update download stalled')
      }
      throw error
    } finally {
      clearTimeout(idle)
    }
  }
}
