import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import archiver from 'archiver'
import { InstallEngine, nodeProbe } from '../Source/Main/InstallEngine'
import type { EngineDependencies } from '../Source/Main/InstallEngine'
import {
  canRemoveInstall,
  checkInstallDirectory,
  MarkerFile,
  stagingDir
} from '../Source/Main/InstallPaths'
import type { Environment } from '../Source/Main/InstallPaths'
import { parseQueryValue, registrationValues, Registry } from '../Source/Main/Registry'
import { locatePayload, PayloadMagic, safeTarget, zipExtractor } from '../Source/Main/ZipExtractor'
import { parseArguments } from '../Source/Main/Arguments'

let root = ''
let environment: Environment

function makeZip(path: string, files: Record<string, string>): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const output = createWriteStream(path)
    const archive = archiver('zip')
    output.on('close', () => {
      resolvePromise()
    })
    archive.on('error', reject)
    archive.pipe(output)
    for (const [name, content] of Object.entries(files)) {
      archive.append(content, { name })
    }
    void archive.finalize()
  })
}

interface Recorder {
  registered: string[]
  shortcuts: string[]
  removedShortcuts: string[]
  stopped: string[]
  registryCalls: string[][]
}

function engineFor(payload: string, recorder: Recorder): InstallEngine {
  const registry = new Registry((_file, args) => {
    recorder.registryCalls.push(args)
    return Promise.resolve({ code: 0, stdout: '' })
  })
  const dependencies: EngineDependencies = {
    environment,
    appData: join(root, 'AppData', 'Roaming'),
    payloadPath: payload,
    version: '1.2.3',
    registry,
    shortcuts: {
      create: (path) => recorder.shortcuts.push(path),
      remove: (path) => recorder.removedShortcuts.push(path)
    },
    processes: {
      stopApp: (dir) => {
        recorder.stopped.push(dir)
        return Promise.resolve()
      }
    },
    extract: zipExtractor
  }
  return new InstallEngine(dependencies)
}

function newRecorder(): Recorder {
  return { registered: [], shortcuts: [], removedShortcuts: [], stopped: [], registryCalls: [] }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ss-install-'))
  environment = {
    localAppData: join(root, 'AppData', 'Local'),
    userProfile: join(root, 'User'),
    windir: join(root, 'Windows'),
    programFiles: [join(root, 'Program Files')]
  }
  mkdirSync(environment.localAppData, { recursive: true })
  mkdirSync(join(environment.userProfile, 'Desktop'), { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('checkInstallDirectory', () => {
  test('accepts a new folder', () => {
    const result = checkInstallDirectory(join(root, 'Apps', 'StreamStudio'), environment, nodeProbe)
    expect(result.ok).toBe(true)
  })

  test('rejects relative paths, drive roots, system folders and protected folders', () => {
    expect(checkInstallDirectory('Apps', environment, nodeProbe).ok).toBe(false)
    expect(checkInstallDirectory('C:\\', environment, nodeProbe).ok).toBe(false)
    expect(checkInstallDirectory(join(environment.windir, 'x'), environment, nodeProbe).ok).toBe(
      false
    )
    expect(checkInstallDirectory(join(root, 'Program Files', 'x'), environment, nodeProbe).ok).toBe(
      false
    )
    expect(
      checkInstallDirectory(join(environment.userProfile, 'Desktop'), environment, nodeProbe).ok
    ).toBe(false)
    expect(checkInstallDirectory(environment.userProfile, environment, nodeProbe).ok).toBe(false)
  })

  test('rejects a folder that holds other files but allows an existing install', () => {
    const folder = join(root, 'Busy')
    mkdirSync(folder)
    writeFileSync(join(folder, 'notes.txt'), 'x')
    expect(checkInstallDirectory(folder, environment, nodeProbe).ok).toBe(false)
    writeFileSync(join(folder, MarkerFile), '{}')
    rmSync(join(folder, 'notes.txt'))
    expect(checkInstallDirectory(folder, environment, nodeProbe).ok).toBe(true)
  })

  test('only removes folders that carry the install marker', () => {
    const folder = join(root, 'Other')
    mkdirSync(folder)
    expect(canRemoveInstall(folder, nodeProbe)).toBe(false)
    writeFileSync(join(folder, MarkerFile), '{}')
    expect(canRemoveInstall(folder, nodeProbe)).toBe(true)
    expect(canRemoveInstall('C:\\', nodeProbe)).toBe(false)
  })
})

describe('InstallEngine', () => {
  test('installs, writes the marker, shortcuts and registry entries', async () => {
    const payload = join(root, 'payload.zip')
    await makeZip(payload, { 'StreamStudio.exe': 'exe', 'resources/data.bin': 'data' })
    const recorder = newRecorder()
    const dir = join(root, 'Apps', 'StreamStudio')
    const phases: string[] = []
    const target = await engineFor(payload, recorder).install(
      { dir, desktopShortcut: true, startMenuShortcut: false, launchAfter: false },
      (progress) => phases.push(progress.phase)
    )
    expect(target).toBe(join(dir, 'StreamStudio.exe'))
    expect(readFileSync(join(dir, 'resources', 'data.bin'), 'utf8')).toBe('data')
    expect(
      (JSON.parse(readFileSync(join(dir, MarkerFile), 'utf8')) as { version: string }).version
    ).toBe('1.2.3')
    expect(recorder.shortcuts).toHaveLength(1)
    expect(recorder.removedShortcuts).toHaveLength(1)
    expect(recorder.registryCalls.some((args) => args.includes('InstallLocation'))).toBe(true)
    expect(phases.at(-1)).toBe('done')
    expect(existsSync(stagingDir(dir))).toBe(false)
  })

  test('replaces an existing install and keeps the old one when the new payload is broken', async () => {
    const good = join(root, 'good.zip')
    const broken = join(root, 'broken.zip')
    await makeZip(good, { 'StreamStudio.exe': 'v1' })
    await makeZip(broken, { 'readme.txt': 'no program' })
    const dir = join(root, 'Apps', 'StreamStudio')
    const options = { dir, desktopShortcut: false, startMenuShortcut: false, launchAfter: false }
    await engineFor(good, newRecorder()).install(options, () => undefined)
    const failure = await engineFor(broken, newRecorder())
      .install(options, () => undefined)
      .then(
        () => null,
        (error: unknown) => error
      )
    expect(failure).toBeInstanceOf(Error)
    expect(readFileSync(join(dir, 'StreamStudio.exe'), 'utf8')).toBe('v1')
    expect(existsSync(stagingDir(dir))).toBe(false)
  })

  test('refuses an unsafe folder', async () => {
    const payload = join(root, 'payload.zip')
    await makeZip(payload, { 'StreamStudio.exe': 'exe' })
    const failure = await engineFor(payload, newRecorder())
      .install(
        { dir: 'C:\\', desktopShortcut: false, startMenuShortcut: false, launchAfter: false },
        () => undefined
      )
      .then(
        () => null,
        (error: unknown) => error
      )
    expect(failure).toBeInstanceOf(Error)
  })

  test('uninstalls only a marked folder and can remove user data', async () => {
    const payload = join(root, 'payload.zip')
    await makeZip(payload, { 'StreamStudio.exe': 'exe', 'a/b.txt': 'x' })
    const dir = join(root, 'Apps', 'StreamStudio')
    const recorder = newRecorder()
    const engine = engineFor(payload, recorder)
    await engine.install(
      { dir, desktopShortcut: true, startMenuShortcut: true, launchAfter: false },
      () => undefined
    )
    const userData = join(root, 'AppData', 'Roaming', 'stream-studio-frontend')
    mkdirSync(userData, { recursive: true })
    writeFileSync(join(userData, 'accounts.bin'), 'secret')
    const leftover = await engine.uninstall(dir, { removeUserData: false }, () => undefined)
    expect(leftover).toEqual([])
    expect(existsSync(dir)).toBe(false)
    expect(existsSync(userData)).toBe(true)

    await engine.install(
      { dir, desktopShortcut: false, startMenuShortcut: false, launchAfter: false },
      () => undefined
    )
    await engine.uninstall(dir, { removeUserData: true }, () => undefined)
    expect(existsSync(userData)).toBe(false)

    const stranger = join(root, 'Stranger')
    mkdirSync(stranger)
    writeFileSync(join(stranger, 'keep.txt'), 'x')
    const failure = await engine
      .uninstall(stranger, { removeUserData: true }, () => undefined)
      .then(
        () => null,
        (error: unknown) => error
      )
    expect(failure).toBeInstanceOf(Error)
    expect(existsSync(join(stranger, 'keep.txt'))).toBe(true)
  })

  test('keeps the running uninstaller file and reports leftovers', async () => {
    const payload = join(root, 'payload.zip')
    await makeZip(payload, { 'StreamStudio.exe': 'exe', 'other.dll': 'x' })
    const dir = join(root, 'Apps', 'StreamStudio')
    const engine = engineFor(payload, newRecorder())
    await engine.install(
      { dir, desktopShortcut: false, startMenuShortcut: false, launchAfter: false },
      () => undefined
    )
    const leftover = await engine.uninstall(
      dir,
      { removeUserData: false },
      () => undefined,
      join(dir, 'StreamStudio.exe')
    )
    expect(leftover).toEqual([dir])
    expect(existsSync(join(dir, 'StreamStudio.exe'))).toBe(true)
    expect(existsSync(join(dir, 'other.dll'))).toBe(false)
  })
})

describe('Registry and arguments', () => {
  test('writes the uninstall command pointing at the app', () => {
    const values = registrationValues({
      dir: 'C:\\Apps\\StreamStudio',
      version: '1.0.0',
      sizeKilobytes: 5
    })
    const uninstall = values.find(([name]) => name === 'UninstallString')
    expect(uninstall?.[2]).toBe('"C:\\Apps\\StreamStudio\\StreamStudio.exe" --uninstall')
  })

  test('parses reg query output', () => {
    const output =
      '\r\nHKEY\\x\r\n    DisplayVersion    REG_SZ    1.2.3\r\n    InstallLocation    REG_SZ    C:\\My Apps\\SS\r\n'
    expect(parseQueryValue(output, 'InstallLocation')).toBe('C:\\My Apps\\SS')
    expect(parseQueryValue(output, 'DisplayVersion')).toBe('1.2.3')
    expect(parseQueryValue(output, 'Missing')).toBe('')
  })

  test('reads an existing install from the registry', async () => {
    const registry = new Registry(() =>
      Promise.resolve({
        code: 0,
        stdout: '    InstallLocation    REG_SZ    C:\\SS\r\n    DisplayVersion    REG_SZ    0.9\r\n'
      })
    )
    expect(await registry.readInstall()).toEqual({ dir: 'C:\\SS', version: '0.9' })
    const missing = new Registry(() => Promise.resolve({ code: 1, stdout: '' }))
    expect(await missing.readInstall()).toBeNull()
  })

  test('parses command line switches', () => {
    const parsed = parseArguments([
      '--silent',
      '--dir=C:\\X',
      '--no-launch',
      '--uninstall',
      '--remove-data'
    ])
    expect(parsed).toMatchObject({
      mode: 'uninstall',
      silent: true,
      dir: 'C:\\X',
      launchAfter: false,
      removeUserData: true,
      desktopShortcut: true
    })
  })
})

describe('payload location', () => {
  test('finds a plain zip and an appended payload', async () => {
    const zip = join(root, 'p.zip')
    await makeZip(zip, { 'StreamStudio.exe': 'abc' })
    const plain = locatePayload(zip)
    expect(plain?.offset).toBe(0)
    const combined = join(root, 'setup.exe')
    const stub = Buffer.from('MZ-stub-data-that-is-not-a-zip')
    const zipBytes = readFileSync(zip)
    const footer = Buffer.alloc(8)
    footer.writeBigUInt64LE(BigInt(zipBytes.length))
    writeFileSync(combined, Buffer.concat([stub, zipBytes, footer, PayloadMagic]))
    const located = locatePayload(combined)
    expect(located).toEqual({ offset: stub.length, length: zipBytes.length })
    const target = join(root, 'out')
    mkdirSync(target)
    await zipExtractor(combined, target, () => undefined)
    expect(readFileSync(join(target, 'StreamStudio.exe'), 'utf8')).toBe('abc')
    expect(locatePayload(join(root, 'missing.bin'))).toBeNull()
  })

  test('refuses paths that escape the target folder', () => {
    expect(safeTarget(root, '../evil.txt')).toBeNull()
    expect(safeTarget(root, 'a/b.txt')).toBe(join(root, 'a', 'b.txt'))
  })
})
