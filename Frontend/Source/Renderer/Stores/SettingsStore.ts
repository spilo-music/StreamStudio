import { readProfile, writeProfile } from '../Services/ProfileStorage'
import type { StoragePort } from '../Services/ProfileStorage'
import { ProcessPriorities } from '@Common/AppPreferences'
import { validFolder } from '@Renderer/Services/RecordingProfiles'
import { videoProfile } from '@Renderer/Services/VideoProfile'
import { isLanguageCode } from '@Common/I18n'
import { defineStore } from 'pinia'
import { emptyInfo, migrateLegacyStream } from '@Renderer/Services/Destinations'
import { toVideoEncoder } from '@Renderer/Services/OutputPayloads'
import { createDefaultSettings } from '@Renderer/Models/SettingsModel'
import type { AppSettings, DestinationConfig } from '@Renderer/Models/SettingsModel'

export const StorageKey = 'streamstudio.settings'

function cloneSettings(source: AppSettings): AppSettings {
  return JSON.parse(JSON.stringify(source)) as AppSettings
}

export function decode(raw: string): AppSettings {
  const defaults = createDefaultSettings()
  const stored = JSON.parse(raw) as Partial<Record<keyof AppSettings, object>> & {
    version?: number
  }
  if (
    (stored.version !== undefined && stored.version !== 1) ||
    !Object.keys(defaults).some((key) => Object.hasOwn(stored, key))
  )
    throw new Error('Invalid settings')
  for (const section of ['general', 'output', 'video', 'hotkeys', 'advanced'] as const) {
    const fields: unknown = stored[section]
    if (fields === undefined) continue
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields))
      throw new Error('Invalid section')
    for (const [name, value] of Object.entries(defaults[section])) {
      if (Object.hasOwn(fields, name) && typeof Reflect.get(fields, name) !== typeof value)
        throw new Error('Invalid setting')
    }
  }
  const storedStream = stored.stream as
    | {
        dynamicBitrate?: boolean
        bitrateKbps?: number
        url?: string
        protocol?: 'Rtmp' | 'Srt'
        destinations?: DestinationConfig[]
      }
    | undefined
  const destinations = (storedStream?.destinations ?? migrateLegacyStream(storedStream)).map(
    (destination) => ({
      ...destination,
      key: '',
      info: { ...emptyInfo(), ...destination.info }
    })
  )
  if (
    destinations.some(
      (d) =>
        !['twitch', 'youtube', 'kick', 'custom'].includes(d.kind) ||
        typeof d.url !== 'string' ||
        typeof d.name !== 'string' ||
        typeof d.id !== 'string' ||
        typeof d.enabled !== 'boolean' ||
        !['Rtmp', 'Srt'].includes(d.protocol)
    )
  )
    throw new Error('Invalid stream destination')
  const output = { ...defaults.output, ...stored.output }
  if (!validFolder(output.recordingPath)) output.recordingPath = defaults.output.recordingPath
  output.encoder = toVideoEncoder(output.encoder)
  const video = { ...defaults.video, ...stored.video }
  if (video.previewScaling !== 'Fill') video.previewScaling = 'Fit'
  if (!videoProfile(video)) {
    video.recordingResolution = ''
    video.outputResolution = defaults.video.outputResolution
    video.fps = defaults.video.fps
  }
  if (video.downscaleFilter !== 'High quality') video.downscaleFilter = 'Standard'
  if (![96, 128, 160, 192, 256, 320].includes(output.audioBitrateKbps))
    output.audioBitrateKbps = defaults.output.audioBitrateKbps
  if (
    !Number.isInteger(output.keyframeIntervalSeconds) ||
    output.keyframeIntervalSeconds < 0 ||
    output.keyframeIntervalSeconds > 10
  )
    output.keyframeIntervalSeconds = defaults.output.keyframeIntervalSeconds
  const advanced = { ...defaults.advanced, ...stored.advanced }
  if (!ProcessPriorities.includes(advanced.processPriority))
    advanced.processPriority = defaults.advanced.processPriority
  output.reconnectDelaySeconds = Math.min(60, Math.max(1, output.reconnectDelaySeconds))
  output.reconnectMaxRetries = Math.min(100, Math.max(1, output.reconnectMaxRetries))
  if (output.recordingQuality === 'Same as stream') {
    output.recordingQuality = 'High Quality'
  }
  const general = { ...defaults.general, ...stored.general }
  if (!isLanguageCode(general.language)) {
    general.language = defaults.general.language
  }
  return {
    general,
    stream: {
      dynamicBitrate:
        typeof storedStream?.dynamicBitrate === 'boolean'
          ? storedStream.dynamicBitrate
          : (defaults.stream.dynamicBitrate ?? true),
      bitrateKbps:
        typeof storedStream?.bitrateKbps === 'number' &&
        Number.isInteger(storedStream.bitrateKbps) &&
        storedStream.bitrateKbps >= 500 &&
        storedStream.bitrateKbps <= 50000
          ? storedStream.bitrateKbps
          : defaults.stream.bitrateKbps,
      destinations
    },
    output,
    video,
    hotkeys: { ...defaults.hotkeys, ...stored.hotkeys },
    advanced
  }
}

export function loadSettings(storage: StoragePort): AppSettings {
  return readProfile(storage, StorageKey, decode, createDefaultSettings())
}

export function encode(settings: AppSettings): string {
  const sanitized = cloneSettings(settings)
  for (const destination of sanitized.stream.destinations) destination.key = ''
  return JSON.stringify({ ...sanitized, version: 1 })
}

export function saveSettings(storage: StoragePort, current: AppSettings, next: AppSettings) {
  writeProfile(storage, StorageKey, current, next, encode)
}

interface SettingsStoreState {
  current: AppSettings
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsStoreState => ({
    current: loadSettings(localStorage)
  }),
  actions: {
    snapshot(): AppSettings {
      return cloneSettings(this.current)
    },
    replace(next: AppSettings): boolean {
      try {
        saveSettings(localStorage, this.current, next)
      } catch {
        return false
      }
      this.current = cloneSettings(next)
      return true
    }
  }
})
