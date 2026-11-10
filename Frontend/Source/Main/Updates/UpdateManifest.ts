export const ComponentNames = ['app', 'backend', 'uninstaller'] as const
export type ComponentName = (typeof ComponentNames)[number]

export interface UpdateComponent {
  name: ComponentName
  file: string
  size: number
  sha512: string
  contentHash: string
  replace: string[]
}

export interface UpdateManifest {
  schema: 1
  version: string
  publishedAt: string
  notes: string
  installerUrl: string
  runtime: string
  components: UpdateComponent[]
}

export interface InstalledState {
  runtime: string
  components: Partial<Record<ComponentName, string>>
}

const MaximumComponentBytes = 2_000_000_000
const MaximumNotesLength = 4000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string') {
    throw new Error(`The update manifest is missing "${key}"`)
  }
  return value
}

function isComponentName(value: string): value is ComponentName {
  return (ComponentNames as readonly string[]).includes(value)
}

function safeReplacePath(path: string): boolean {
  if (!path.startsWith('resources/') || path.length > 200) {
    return false
  }
  return path
    .split('/')
    .every(
      (part) =>
        part !== '' &&
        part !== '.' &&
        part !== '..' &&
        !/[:<>|"?*]/.test(part) &&
        !part.includes(String.fromCharCode(92))
    )
}

function parseComponent(value: unknown): UpdateComponent {
  if (!isRecord(value)) {
    throw new Error('The update manifest has an invalid component')
  }
  const name = text(value, 'name')
  const file = text(value, 'file')
  const sha512 = text(value, 'sha512')
  const contentHash = text(value, 'contentHash')
  const size = value['size']
  const replace = value['replace']
  if (!isComponentName(name)) {
    throw new Error(`Unknown update component "${name}"`)
  }
  if (!/^[A-Za-z0-9._-]{1,100}\.zip$/.test(file) || file.startsWith('.')) {
    throw new Error(`Invalid update file name for ${name}`)
  }
  if (!/^[0-9a-f]{128}$/.test(sha512) || !/^[0-9a-f]{64}$/.test(contentHash)) {
    throw new Error(`Invalid checksum for ${name}`)
  }
  if (
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > MaximumComponentBytes
  ) {
    throw new Error(`Invalid size for ${name}`)
  }
  if (
    !Array.isArray(replace) ||
    replace.length === 0 ||
    replace.length > 8 ||
    !replace.every((entry): entry is string => typeof entry === 'string' && safeReplacePath(entry))
  ) {
    throw new Error(`Invalid install paths for ${name}`)
  }
  return { name, file, size, sha512, contentHash, replace }
}

export function parseManifest(source: string): UpdateManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch {
    throw new Error('The update manifest is not valid JSON')
  }
  if (!isRecord(parsed) || parsed['schema'] !== 1) {
    throw new Error('The update manifest has an unsupported format')
  }
  const version = text(parsed, 'version')
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) {
    throw new Error('The update manifest has an invalid version')
  }
  const notes = text(parsed, 'notes')
  const installerUrl = text(parsed, 'installerUrl')
  const runtime = text(parsed, 'runtime')
  if (notes.length > MaximumNotesLength) {
    throw new Error('The update notes are too long')
  }
  if (installerUrl !== '' && !/^https:\/\/[^\s]+$/.test(installerUrl)) {
    throw new Error('The installer address must use https')
  }
  if (!/^[0-9a-f]{64}$/.test(runtime)) {
    throw new Error('The update manifest has an invalid runtime checksum')
  }
  const list = parsed['components']
  if (!Array.isArray(list) || list.length === 0 || list.length > ComponentNames.length) {
    throw new Error('The update manifest has no components')
  }
  const components = list.map(parseComponent)
  if (new Set(components.map((component) => component.name)).size !== components.length) {
    throw new Error('The update manifest repeats a component')
  }
  return {
    schema: 1,
    version,
    publishedAt: text(parsed, 'publishedAt'),
    notes,
    installerUrl,
    runtime,
    components
  }
}

export function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0)
    if (difference !== 0) {
      return difference < 0 ? -1 : 1
    }
  }
  return 0
}

export function parseInstalledState(source: string): InstalledState | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch {
    return null
  }
  if (!isRecord(parsed) || typeof parsed['runtime'] !== 'string') {
    return null
  }
  const components: InstalledState['components'] = {}
  const raw = parsed['components']
  if (isRecord(raw)) {
    for (const name of ComponentNames) {
      const hash = raw[name]
      if (typeof hash === 'string') {
        components[name] = hash
      }
    }
  }
  return { runtime: parsed['runtime'], components }
}

export function needsFullInstall(
  manifest: UpdateManifest,
  installed: InstalledState | null
): boolean {
  return installed !== null && installed.runtime !== manifest.runtime
}

export function componentsToDownload(
  manifest: UpdateManifest,
  installed: InstalledState | null
): UpdateComponent[] {
  return manifest.components.filter(
    (component) => installed?.components[component.name] !== component.contentHash
  )
}

export function stateAfter(
  manifest: UpdateManifest,
  installed: InstalledState | null
): InstalledState {
  const components: InstalledState['components'] = { ...installed?.components }
  for (const component of manifest.components) {
    components[component.name] = component.contentHash
  }
  return { runtime: manifest.runtime, components }
}
