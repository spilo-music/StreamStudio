import type { ExistingInstall } from '@Common/InstallerContract'
import { AppExecutable, AppName, RegistryKey } from './InstallPaths'

export interface CommandResult {
  code: number
  stdout: string
}

export type CommandRunner = (file: string, args: string[]) => Promise<CommandResult>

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

export function parseQueryValue(output: string, name: string): string {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+REG_\w+\s+(.*)$/.exec(line)
    if (match?.[1] === name) {
      return (match[2] ?? '').trim()
    }
  }
  return ''
}

export class Registry {
  public constructor(private readonly run: CommandRunner) {}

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
    const result = await this.run('reg.exe', ['query', RegistryKey])
    if (result.code !== 0) {
      return null
    }
    const dir = parseQueryValue(result.stdout, 'InstallLocation')
    if (dir === '') {
      return null
    }
    return { dir, version: parseQueryValue(result.stdout, 'DisplayVersion') }
  }
}
