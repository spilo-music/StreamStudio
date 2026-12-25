import { createDefaultSettings, type AppSettings } from '../Models/SettingsModel'
import { StorageKey, decode, encode } from '../Stores/SettingsStore'
import {
  CameraKind,
  DisplayKind,
  WindowKind,
  sceneKey,
  validate,
  validTransition,
  type SceneCollection,
  type Collection
} from './SceneCollection'
import {
  key as filterKey,
  validate as validateFilters,
  type FilterProfiles
} from './FilterProfiles'
import { DestinationPresets, emptyInfo } from './Destinations'
import { videoProfile } from './VideoProfile'
import { validFolder } from './RecordingProfiles'
import type { AudioFilterInfo } from '@Protocol/ProtocolTypes'

const transitionKey = 'streamstudio.transition.v1'
interface Profile {
  format: 'StreamStudio'
  version: 1
  settings: AppSettings & { version: 1 }
  collection: Collection
  transition: { kind: string; durationMs: number }
  filters: AudioFilterInfo[][]
}
function portable(settings: AppSettings) {
  const copy = JSON.parse(encode(settings)) as Profile['settings']
  for (const target of copy.stream.destinations) {
    // A custom URL may itself be a bearer credential.
    target.url = DestinationPresets[target.kind].url
    if (target.kind === 'custom') target.enabled = false
  }
  return copy
}
// Only called with a detached snapshot or freshly parsed JSON. Old v1 files
// can contain identifiers which also exist on a different Mac.
function clearDevices(collection: Collection) {
  for (const scene of collection.scenes) {
    scene.display = null
    delete scene.requireDisplayChoice
    for (const layer of scene.layers) {
      if ([CameraKind, DisplayKind, WindowKind].includes(layer.kind)) layer.value = ''
    }
  }
  return collection
}

export interface LocalDevices {
  displays: { id: number; width: number; height: number }[]
  cameras: { id: string; name: string }[]
}
export function deviceChoices(collection: Collection) {
  return collection.scenes.flatMap((scene) =>
    scene.layers
      .filter((layer) => layer.kind === DisplayKind || layer.kind === CameraKind)
      .map((layer) => ({
        scene: scene.name,
        source: layer.name,
        camera: layer.kind === CameraKind,
        id: null as string | number | null
      }))
  )
}

export function pairDevices(
  collection: Collection,
  choices: ReturnType<typeof deviceChoices>,
  devices: LocalDevices
) {
  const result = structuredClone(collection)
  for (const choice of choices) {
    const scene = result.scenes.find((s) => s.name === choice.scene)
    const layer = scene?.layers.find((l) => l.name === choice.source)
    if (!scene || !layer || layer.kind !== (choice.camera ? CameraKind : DisplayKind))
      throw new Error('Profile source changed. Reopen the profile.')
    if (choice.id === null) continue
    if (choice.camera) {
      const camera = devices.cameras.find((c) => c.id === choice.id)
      if (!camera) throw new Error('Camera unavailable. Refresh devices and choose again.')
      layer.value = camera.id
    } else {
      const display = devices.displays.find((d) => d.id === choice.id)
      if (!display) throw new Error('Display unavailable. Refresh devices and choose again.')
      scene.display = display.id
    }
  }
  return validate(result)
}

export function exportStudio(
  settings: AppSettings,
  scenes: SceneCollection,
  filters: FilterProfiles
) {
  const profile: Profile = {
    format: 'StreamStudio',
    version: 1,
    settings: portable(settings),
    collection: clearDevices(scenes.snapshot()),
    transition: scenes.transition(),
    filters: [filters.get(0), filters.get(1)]
  }
  return JSON.stringify(profile)
}
export function parseStudio(raw: string) {
  const p = JSON.parse(raw) as Omit<Profile, 'format' | 'version' | 'settings'> & {
    format: unknown
    version: unknown
    settings: AppSettings & { version: unknown }
  }
  if (p.format !== 'StreamStudio' || p.version !== 1 || p.settings.version !== 1)
    throw new Error('Unsupported StreamStudio profile')
  const settings = p.settings
  for (const section of Object.keys(createDefaultSettings()) as (keyof AppSettings)[]) {
    const fields: unknown = settings[section]
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields))
      throw new Error('Missing profile section')
  }
  if (
    !Array.isArray(settings.stream.destinations) ||
    !videoProfile(settings.video) ||
    !validFolder(settings.output.recordingPath) ||
    !validTransition(p.transition.kind, p.transition.durationMs)
  )
    throw new Error('Invalid profile settings')
  for (const d of settings.stream.destinations) {
    const info: unknown = d.info
    if (
      typeof info !== 'object' ||
      info === null ||
      Object.keys(emptyInfo()).some((field) => typeof Reflect.get(info, field) !== 'string')
    )
      throw new Error('Invalid destination metadata')
  }
  const decoded = decode(JSON.stringify(settings))
  const collection = clearDevices(validate(p.collection))
  for (const scene of collection.scenes) {
    if (scene.layers.some((layer) => layer.kind === DisplayKind)) scene.requireDisplayChoice = true
  }
  return {
    settings: portable(decoded),
    collection,
    transition: p.transition,
    filters: validateFilters(p.filters)
  }
}
type StorageTarget = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export function installStudio(storage: StorageTarget, profile: ReturnType<typeof parseStudio>) {
  const changes = new Map<string, string>()
  for (const [name, value] of [
    [StorageKey, profile.settings],
    [sceneKey, profile.collection],
    [transitionKey, profile.transition],
    [filterKey, profile.filters]
  ] as const) {
    const previous = storage.getItem(name)
    if (previous !== null) {
      // A damaged primary must not prevent recovery or replace the last usable backup.
      try {
        if (name === sceneKey) validate(JSON.parse(previous) as Collection)
        if (name === filterKey) validateFilters(JSON.parse(previous) as AudioFilterInfo[][])
        changes.set(name + '.previous', name === StorageKey ? encode(decode(previous)) : previous)
      } catch {
        // Keep the existing fallback.
      }
    }
    changes.set(name, JSON.stringify(value))
  }
  const before = new Map<string, string | null>()
  try {
    for (const [name, value] of changes) {
      const old = storage.getItem(name)
      storage.setItem(name, value)
      before.set(name, old)
    }
  } catch (error) {
    // Free space before restoring older, potentially larger documents.
    for (const name of before.keys()) storage.removeItem(name)
    for (const [name, value] of before) if (value !== null) storage.setItem(name, value)
    throw error
  }
}
