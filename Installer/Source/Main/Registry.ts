import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ExistingInstall } from '@Common/InstallerContract'
import { AppExecutable, AppName, RegistryKey } from './InstallPaths'

export interface CommandResult {
  code: number
  stdout: string
}

export type CommandRunner = (file: string, args: string[]) => Promise<CommandResult>

export type ExportReader = (path: string) => Promise<string | null>

export interface RegistrationInfo {
  dir: string
  version: string
  sizeKilobytes: number
}

type RegistryType = 'REG_SZ' | 'REG_DWORD'

export function registrationValues(info: RegistrationInfo): [string, RegistryType, string][] {
  const executable = `${info.dir}\\${AppExecutable}`
  return [
    ['DisplayName', 'REG_SZ', AppName],
    ['DisplayVersion', 'REG_SZ', info.version],
    ['Publisher', 'REG_SZ', AppName],
    ['InstallLocation', 'REG_SZ', info.dir],
    ['DisplayIcon', 'REG_SZ', executable],
    ['UninstallString', 'REG_SZ', `"${executable}" --uninstall`],
    ['EstimatedSize', 'REG_DWORD', String(info.sizeKilobytes)],
    ['NoModify', 'REG_DWORD', '1'],
    ['NoRepair', 'REG_DWORD', '1']
  ]
}

export function parseRegExport(text: string, name: string): string {
  const prefix = `"${name}"="`
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith(prefix) && trimmed.endsWith('"')) {
      return trimmed.slice(prefix.length, -1).replace(/\\(.)/g, '$1')
    }
  }
  return ''
}

export const readUtf16Export: ExportReader = async (path) => {
  try {
    const bytes = await readFile(path)
    const text = bytes.toString('utf16le')
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  } catch {
    return null
  } finally {
    await rm(path, { force: true })
  }
}

export class Registry {
  public constructor(
    private readonly run: CommandRunner,
    private readonly readExport: ExportReader = readUtf16Export,
    private readonly tempFile: () => string = () =>
      join(tmpdir(), `streamstudio-registry-${String(Date.now())}.reg`)
  ) {}

  public async register(info: RegistrationInfo): Promise<void> {
    for (const [name, type, data] of registrationValues(info)) {
      const result = await this.run('reg.exe', [
        'add',
        RegistryKey,
        '/v',
        name,
        '/t',
        type,
        '/d',
        data,
        '/f'
      ])
      if (result.code !== 0) {
        throw new Error('Could not register the app with Windows')
      }
    }
  }

  public async unregister(): Promise<void> {
    await this.run('reg.exe', ['delete', RegistryKey, '/f'])
  }

  public async readInstall(): Promise<ExistingInstall | null> {
    const file = this.tempFile()
    const result = await this.run('reg.exe', ['export', RegistryKey, file, '/y'])
    if (result.code !== 0) {
      return null
    }
    const text = await this.readExport(file)
    if (text === null) {
      return null
    }
    const dir = parseRegExport(text, 'InstallLocation')
    if (dir === '') {
      return null
    }
    return { dir, version: parseRegExport(text, 'DisplayVersion') }
  }
}
