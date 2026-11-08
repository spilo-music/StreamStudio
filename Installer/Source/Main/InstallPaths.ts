import { basename, dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'
import type { DirectoryCheck } from '@Common/InstallerContract'

export const AppName = 'StreamStudio'
export const MarkerFile = 'StreamStudio.install.json'
export const AppExecutable = 'StreamStudio.exe'
export const RegistryKey =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\StreamStudio'
export const UserDataFolders = ['stream-studio-frontend', 'StreamStudio']

export interface FileSystemProbe {
  exists(path: string): boolean
  isDirectory(path: string): boolean
  list(path: string): string[]
}

export interface Environment {
  localAppData: string
  userProfile: string
  windir: string
  programFiles: string[]
}

export function defaultInstallDir(environment: Environment): string {
  return join(environment.localAppData, 'Programs', AppName)
}

function sameLocation(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

function isInside(parent: string, child: string): boolean {
  const normalizedParent = parent.toLowerCase().replace(/[\\/]+$/, '')
  const normalizedChild = child.toLowerCase()
  return normalizedChild === normalizedParent || normalizedChild.startsWith(normalizedParent + sep)
}

function isForbiddenRoot(path: string, environment: Environment): boolean {
  const protectedPaths = [
    environment.userProfile,
    environment.localAppData,
    dirname(environment.localAppData),
    join(environment.userProfile, 'Desktop'),
    join(environment.userProfile, 'Documents'),
    join(environment.userProfile, 'Downloads'),
    join(environment.localAppData, 'Programs')
  ]
  return protectedPaths.some((candidate) => sameLocation(candidate, path))
}

export function checkInstallDirectory(
  input: string,
  environment: Environment,
  probe: FileSystemProbe
): DirectoryCheck {
  const trimmed = input.trim()
  if (trimmed === '' || !isAbsolute(trimmed) || trimmed.includes('"')) {
    return { ok: false, resolved: trimmed, message: 'Choose a full folder path.' }
  }
  const resolved = resolve(trimmed)
  const root = parse(resolved).root
  if (sameLocation(resolved, root)) {
    return { ok: false, resolved, message: 'Pick a folder, not a whole drive.' }
  }
  if (isInside(environment.windir, resolved)) {
    return { ok: false, resolved, message: 'The Windows folder cannot be used.' }
  }
  if (environment.programFiles.some((folder) => folder !== '' && isInside(folder, resolved))) {
    return {
      ok: false,
      resolved,
      message: 'Program Files needs administrator rights. Pick a folder in your user profile.'
    }
  }
  if (isForbiddenRoot(resolved, environment)) {
    return {
      ok: false,
      resolved,
      message: 'Pick a dedicated folder, for example one called StreamStudio.'
    }
  }
  if (probe.exists(resolved)) {
    if (!probe.isDirectory(resolved)) {
      return { ok: false, resolved, message: 'That path is a file, not a folder.' }
    }
    const entries = probe.list(resolved)
    if (entries.length > 0 && !entries.includes(MarkerFile)) {
      return {
        ok: false,
        resolved,
        message: 'That folder already has other files in it. Pick an empty folder or a new one.'
      }
    }
  }
  return { ok: true, resolved, message: '' }
}

export function canRemoveInstall(dir: string, probe: FileSystemProbe): boolean {
  if (dir === '' || !isAbsolute(dir) || dir.includes('"')) {
    return false
  }
  const resolved = resolve(dir)
  if (sameLocation(resolved, parse(resolved).root)) {
    return false
  }
  return probe.isDirectory(resolved) && probe.exists(join(resolved, MarkerFile))
}

export function stagingDir(dir: string): string {
  return join(dirname(dir), `${basename(dir)}.installing`)
}

export function backupDir(dir: string): string {
  return join(dirname(dir), `${basename(dir)}.old`)
}

export function startMenuFolder(appData: string): string {
  return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
}
