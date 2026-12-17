import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UpdateStatus } from '../Source/Common/UpdateContract'
import { writeApplyFiles } from '../Source/Main/Updates/ApplyUpdate'
import {
  compareVersions,
  componentsToDownload,
  needsFullInstall,
  parseInstalledState,
  parseManifest,
  stateAfter
} from '../Source/Main/Updates/UpdateManifest'
import type { UpdateManifest } from '../Source/Main/Updates/UpdateManifest'
import { resolveUpdateUrl } from '../Source/Main/Updates/UpdateConfig'
import { UpdateService } from '../Source/Main/Updates/UpdateService'
import { verifyManifest } from '../Source/Main/Updates/UpdateSignature'

setDefaultTimeout(60_000)

const directories: string[] = []

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'streamstudio-update-'))
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

const keys = generateKeyPairSync('ed25519')
const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

function signText(text: string): string {
  return sign(null, Buffer.from(text), keys.privateKey).toString('base64')
}

function hex(length: number, digit = 'a'): string {
  return digit.repeat(length)
}

function manifestFor(
  version: string,
  files: Record<string, Buffer>,
  runtime = hex(64, '1')
): UpdateManifest {
  return {
    schema: 1,
    version,
    publishedAt: '2026-11-10T00:00:00.000Z',
    notes: 'Fixes',
    installerUrl: 'https://example.test/download',
    runtime,
    components: Object.entries(files).map(([name, content]) => ({
      name: name as 'app' | 'backend' | 'uninstaller',
      file: `${name}-1.zip`,
      size: content.length,
      sha512: createHash('sha512').update(content).digest('hex'),
      contentHash: createHash('sha256').update(`${name}${version}`).digest('hex'),
      replace: [name === 'app' ? 'resources/app.asar' : `resources/${name}`]
    }))
  }
}

describe('update manifest', () => {
  const valid = manifestFor('1.2.3', { app: Buffer.from('app') })

  test('accepts a well formed manifest', () => {
    expect(parseManifest(JSON.stringify(valid)).version).toBe('1.2.3')
  })

  test('rejects unsafe or malformed content', () => {
    const bad = (change: (manifest: Record<string, unknown>) => void): void => {
      const copy = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>
      change(copy)
      expect(() => parseManifest(JSON.stringify(copy))).toThrow()
    }
    const first = (manifest: Record<string, unknown>): Record<string, unknown> =>
      (manifest['components'] as Record<string, unknown>[])[0] as Record<string, unknown>
    expect(() => parseManifest('nope')).toThrow()
    bad((manifest) => (manifest['version'] = '1.2'))
    bad((manifest) => (manifest['schema'] = 2))
    bad((manifest) => (manifest['installerUrl'] = 'http://example.test/x'))
    bad((manifest) => (first(manifest)['file'] = '../app.zip'))
    bad((manifest) => (first(manifest)['name'] = 'runtime'))
    bad((manifest) => (first(manifest)['replace'] = ['resources/../../Windows']))
    bad((manifest) => (first(manifest)['replace'] = ['C:/Windows/system32']))
    bad((manifest) => (first(manifest)['replace'] = ['other/app.asar']))
    bad((manifest) => (first(manifest)['sha512'] = 'abc'))
    bad((manifest) => (first(manifest)['size'] = 5_000_000_000))
    bad((manifest) => (manifest['components'] = [first(manifest), first(manifest)]))
  })

  test('compares versions numerically', () => {
    expect(compareVersions('0.3.10', '0.3.9')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.9.9', '1.0.0')).toBe(-1)
  })

  test('downloads only what changed and flags a new runtime', () => {
    const manifest = manifestFor('2.0.0', { app: Buffer.from('a'), backend: Buffer.from('b') })
    const backend = manifest.components[1]
    const installed = parseInstalledState(
      JSON.stringify({
        runtime: manifest.runtime,
        components: { backend: backend?.contentHash, app: 'old' }
      })
    )
    expect(componentsToDownload(manifest, installed).map((entry) => entry.name)).toEqual(['app'])
    expect(componentsToDownload(manifest, null)).toHaveLength(2)
    expect(needsFullInstall(manifest, installed)).toBe(false)
    expect(needsFullInstall(manifest, { runtime: hex(64, '2'), components: {} })).toBe(true)
    expect(needsFullInstall(manifest, null)).toBe(false)
    expect(stateAfter(manifest, installed).components.app).toBe(manifest.components[0]?.contentHash)
    expect(parseInstalledState('garbage')).toBeNull()
  })

  test('only accepts https update addresses, or local http for testing', () => {
    expect(resolveUpdateUrl('https://updates.example.test/base')).toBe(
      'https://updates.example.test/base/'
    )
    expect(resolveUpdateUrl('http://127.0.0.1:9000/')).toBe('http://127.0.0.1:9000/')
    expect(() => resolveUpdateUrl('http://updates.example.test/')).toThrow()
  })
})

describe('update signature', () => {
  test('accepts the real signature and rejects changes or other keys', () => {
    const text = Buffer.from('{"schema":1}')
    const signature = signText(text.toString())
    expect(verifyManifest(text, signature, publicKey)).toBe(true)
    expect(verifyManifest(Buffer.from('{"schema":2}'), signature, publicKey)).toBe(false)
    const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' })
    expect(verifyManifest(text, signature, other.toString('base64'))).toBe(false)
    expect(verifyManifest(text, 'not a signature', publicKey)).toBe(false)
  })
})

function server(files: Record<string, Buffer>): (url: string) => Promise<Response> {
  return (url) => {
    const name = new URL(url).pathname.split('/').pop() ?? ''
    const content = files[name]
    return Promise.resolve(
      content === undefined
        ? new Response('missing', { status: 404 })
        : new Response(new Uint8Array(content))
    )
  }
}

function makeService(
  fetcher: (url: string) => Promise<Response>,
  installed: ReturnType<typeof parseInstalledState> = null
): { service: UpdateService; stageRoot: string; statuses: UpdateStatus[] } {
  const stageRoot = join(temporary(), 'stage')
  const statuses: UpdateStatus[] = []
  const service = new UpdateService({
    baseUrl: 'https://updates.example.test/',
    currentVersion: '1.0.0',
    publicKey,
    stageRoot,
    supported: true,
    fetcher,
    readInstalled: () => installed,
    onChange: (status) => statuses.push(status)
  })
  return { service, stageRoot, statuses }
}

function published(
  manifest: UpdateManifest,
  files: Record<string, Buffer>
): Record<string, Buffer> {
  const text = JSON.stringify(manifest)
  return {
    'latest.json': Buffer.from(text),
    'latest.json.sig': Buffer.from(signText(text)),
    ...files
  }
}

describe('update service', () => {
  const app = Buffer.from('new application bytes')

  test('downloads a newer version and prepares it', async () => {
    const manifest = manifestFor('1.1.0', { app })
    const { service, stageRoot, statuses } = makeService(
      server(published(manifest, { 'app-1.zip': app }))
    )
    await service.check()
    const status = service.status()
    expect(status.phase).toBe('ready')
    expect(status.availableVersion).toBe('1.1.0')
    expect(statuses.some((entry) => entry.phase === 'downloading')).toBe(true)
    const prepared = service.preparedUpdate()
    expect(prepared?.stageDirectory).toBe(join(stageRoot, '1.1.0'))
    expect(readFileSync(join(stageRoot, '1.1.0', 'app-1.zip'))).toEqual(app)
    const plan = JSON.parse(readFileSync(join(stageRoot, '1.1.0', 'plan.json'), 'utf8')) as {
      components: { file: string; size: number; sha512: string }[]
    }
    expect(plan.components[0]?.file).toBe('app-1.zip')
    expect(plan.components[0]?.size).toBe(app.length)
    expect(plan.components[0]?.sha512).toMatch(/^[0-9a-f]{128}$/)
    expect(existsSync(join(stageRoot, '1.1.0', 'state.json'))).toBe(true)
  })

  test('ignores the same or an older version', async () => {
    const manifest = manifestFor('1.0.0', { app })
    const { service } = makeService(server(published(manifest, { 'app-1.zip': app })))
    await service.check()
    expect(service.status().phase).toBe('idle')
    expect(service.preparedUpdate()).toBeNull()
  })

  test('refuses a manifest whose signature does not match', async () => {
    const manifest = manifestFor('1.1.0', { app })
    const files = published(manifest, { 'app-1.zip': app })
    files['latest.json'] = Buffer.from(JSON.stringify({ ...manifest, version: '9.9.9' }))
    const { service } = makeService(server(files))
    await service.check()
    expect(service.status().phase).toBe('error')
    expect(service.status().error).toContain('could not be verified')
  })

  test('rejects a download that fails the checksum and leaves nothing behind', async () => {
    const manifest = manifestFor('1.1.0', { app })
    const tampered = Buffer.from('new application bytez')
    const { service, stageRoot } = makeService(
      server(published(manifest, { 'app-1.zip': tampered }))
    )
    await service.check()
    expect(service.status().phase).toBe('error')
    expect(service.status().error).toContain('integrity')
    expect(existsSync(join(stageRoot, '1.1.0', 'app-1.zip'))).toBe(false)
    expect(existsSync(join(stageRoot, '1.1.0', 'app-1.zip.part'))).toBe(false)
  })

  test('rejects a download larger than announced', async () => {
    const manifest = manifestFor('1.1.0', { app })
    const bigger = Buffer.concat([app, Buffer.from('extra')])
    const { service } = makeService(server(published(manifest, { 'app-1.zip': bigger })))
    await service.check()
    expect(service.status().error).toContain('larger than announced')
  })

  test('skips components the install already has', async () => {
    const backend = Buffer.from('backend bytes')
    const manifest = manifestFor('1.1.0', { app, backend })
    const installed = parseInstalledState(
      JSON.stringify({
        runtime: manifest.runtime,
        components: { backend: manifest.components[1]?.contentHash }
      })
    )
    const requested: string[] = []
    const base = server(published(manifest, { 'app-1.zip': app }))
    const { service } = makeService((url) => {
      requested.push(new URL(url).pathname.split('/').pop() ?? '')
      return base(url)
    }, installed)
    await service.check()
    expect(service.status().phase).toBe('ready')
    expect(requested).not.toContain('backend-1.zip')
  })

  test('asks for a fresh installer when the runtime changed', async () => {
    const manifest = manifestFor('1.1.0', { app }, hex(64, '2'))
    const installed = { runtime: hex(64, '1'), components: {} }
    const { service } = makeService(server(published(manifest, { 'app-1.zip': app })), installed)
    await service.check()
    expect(service.status().phase).toBe('reinstall')
    expect(service.status().installerUrl).toBe('https://example.test/download')
    expect(service.preparedUpdate()).toBeNull()
  })

  test('can look for a newer version without downloading anything', async () => {
    const manifest = manifestFor('1.1.0', { app })
    const { service, stageRoot, statuses } = makeService(
      server(published(manifest, { 'app-1.zip': app }))
    )
    const found = await service.available(1000)
    expect(found?.version).toBe('1.1.0')
    expect(found?.reinstall).toBe(false)
    expect(existsSync(stageRoot)).toBe(false)
    expect(statuses).toHaveLength(0)
    const same = makeService(server(published(manifestFor('1.0.0', { app }), { 'app-1.zip': app })))
    expect(await same.service.available(1000)).toBeNull()
    const runtime = makeService(
      server(published(manifestFor('1.1.0', { app }, hex(64, '2')), { 'app-1.zip': app })),
      { runtime: hex(64, '1'), components: {} }
    )
    expect((await runtime.service.available(1000))?.reinstall).toBe(true)
  })

  test('reports an unreachable server without crashing', async () => {
    const { service } = makeService(() => Promise.reject(new Error('offline')))
    await service.check()
    expect(service.status().phase).toBe('error')
    expect(service.status().error).toBe('offline')
  })
})

function zipFolder(source: string, target: string): void {
  const result = spawnSync(join(process.env['SystemRoot'] ?? 'C:/Windows', 'System32', 'tar.exe'), [
    '-a',
    '-cf',
    target,
    '-C',
    source,
    '.'
  ])
  expect(result.status).toBe(0)
}

function runApply(root: string): { ok: boolean; message: string } {
  const run = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'ApplyUpdate.ps1'],
    { cwd: root, encoding: 'utf8' }
  )
  expect(run.status).toBe(0)
  return JSON.parse(readFileSync(join(root, 'result.json'), 'utf8').replace(/^\uFEFF/, '')) as {
    ok: boolean
    message: string
  }
}

describe.skipIf(process.platform !== 'win32')('apply script', () => {
  function fakeInstall(folder: string): { root: string; install: string; stage: string } {
    const root = temporary()
    const install = join(root, folder, 'StreamStudio')
    mkdirSync(join(install, 'resources', 'Backend'), { recursive: true })
    writeFileSync(join(install, 'resources', 'app.asar'), 'old app')
    writeFileSync(join(install, 'resources', 'Backend', 'engine.txt'), 'old engine')
    writeFileSync(join(install, 'resources', 'components.json'), '{"old":true}')
    const stage = join(root, 'stage', '9.9.9')
    mkdirSync(stage, { recursive: true })
    return { root: join(root, 'stage'), install, stage }
  }

  function request(paths: { root: string; install: string; stage: string }): void {
    writeApplyFiles({
      installDirectory: paths.install,
      stageRoot: paths.root,
      stageDirectory: paths.stage,
      executable: join(paths.install, 'missing.exe'),
      processId: 2_000_000_000,
      version: '9.9.9',
      arguments: []
    })
  }

  function swapScenario(folder: string): void {
    const paths = fakeInstall(folder)
    const payload = join(paths.root, 'payload')
    mkdirSync(join(payload, 'resources', 'Backend'), { recursive: true })
    writeFileSync(join(payload, 'resources', 'app.asar'), 'new app')
    writeFileSync(join(payload, 'resources', 'Backend', 'engine.txt'), 'new engine')
    zipFolder(payload, join(paths.stage, 'both.zip'))
    writeFileSync(
      join(paths.stage, 'plan.json'),
      JSON.stringify({
        components: [{ file: 'both.zip', replace: ['resources/app.asar', 'resources/Backend'] }]
      })
    )
    writeFileSync(join(paths.stage, 'state.json'), '{"runtime":"r","components":{}}')
    request(paths)
    const result = runApply(paths.root)
    expect(result.ok).toBe(true)
    expect(readFileSync(join(paths.install, 'resources', 'app.asar'), 'utf8')).toBe('new app')
    expect(readFileSync(join(paths.install, 'resources', 'Backend', 'engine.txt'), 'utf8')).toBe(
      'new engine'
    )
    expect(readFileSync(join(paths.install, 'resources', 'components.json'), 'utf8')).toBe(
      '{"runtime":"r","components":{}}'
    )
    expect(existsSync(join(paths.install, 'resources', 'app.asar.old'))).toBe(false)
    expect(existsSync(join(paths.install, 'resources', 'Backend.old'))).toBe(false)
    expect(existsSync(paths.stage)).toBe(false)
  }

  test('swaps the files in a plain folder', () => {
    swapScenario('Programs')
  })

  test('swaps the files in a folder with accented letters', () => {
    swapScenario('Prøgram Files é')
  })

  test('starts the app again with the same command line switches', () => {
    const paths = fakeInstall('Programs')
    const payload = join(paths.root, 'payload')
    mkdirSync(join(payload, 'resources'), { recursive: true })
    writeFileSync(join(payload, 'resources', 'app.asar'), 'new app')
    zipFolder(payload, join(paths.stage, 'app.zip'))
    writeFileSync(
      join(paths.stage, 'plan.json'),
      JSON.stringify({ components: [{ file: 'app.zip', replace: ['resources/app.asar'] }] })
    )
    writeFileSync(join(paths.stage, 'state.json'), '{"runtime":"r","components":{}}')
    const shell = join(process.env['SystemRoot'] ?? 'C:/Windows', 'System32', 'cmd.exe')
    writeApplyFiles({
      installDirectory: paths.install,
      stageRoot: paths.root,
      stageDirectory: paths.stage,
      executable: shell,
      processId: 2_000_000_000,
      version: '9.9.9',
      arguments: ['/c', 'echo launched with switches>started.txt']
    })
    expect(runApply(paths.root).ok).toBe(true)
    const flag = join(paths.install, 'started.txt')
    for (let attempt = 0; attempt < 40 && !existsSync(flag); attempt += 1) {
      spawnSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Milliseconds 250'])
    }
    expect(existsSync(flag)).toBe(true)
  })

  test('restores the previous version when a package cannot be unpacked', () => {
    const paths = fakeInstall('Prøgram Files é')
    const good = join(paths.root, 'good')
    mkdirSync(join(good, 'resources'), { recursive: true })
    writeFileSync(join(good, 'resources', 'app.asar'), 'new app')
    zipFolder(good, join(paths.stage, 'first.zip'))
    writeFileSync(join(paths.stage, 'second.zip'), 'this is not a zip file')
    writeFileSync(
      join(paths.stage, 'plan.json'),
      JSON.stringify({
        components: [
          { file: 'first.zip', replace: ['resources/app.asar'] },
          { file: 'second.zip', replace: ['resources/Backend'] }
        ]
      })
    )
    writeFileSync(join(paths.stage, 'state.json'), '{"runtime":"r","components":{}}')
    request(paths)
    const result = runApply(paths.root)
    expect(result.ok).toBe(false)
    expect(readFileSync(join(paths.install, 'resources', 'app.asar'), 'utf8')).toBe('old app')
    expect(readFileSync(join(paths.install, 'resources', 'Backend', 'engine.txt'), 'utf8')).toBe(
      'old engine'
    )
    expect(readFileSync(join(paths.install, 'resources', 'components.json'), 'utf8')).toBe(
      '{"old":true}'
    )
    expect(existsSync(join(paths.install, 'resources', 'app.asar.old'))).toBe(false)
  })
})
