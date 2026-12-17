import { isLanguageCode } from '@Common/I18n'
import { defineStore } from 'pinia'
import { emptyInfo, migrateLegacyStream } from '@Renderer/Services/Destinations'
import { toVideoEncoder } from '@Renderer/Services/OutputPayloads'
import { createDefaultSettings } from '@Renderer/Models/SettingsModel'
import type { AppSettings, DestinationConfig } from '@Renderer/Models/SettingsModel'

const StorageKey = 'streamstudio.settings'

function cloneSettings(source: AppSettings): AppSettings {
  return JSON.parse(JSON.stringify(source)) as AppSettings
}

function loadPersisted(defaults: AppSettings): AppSettings {
  try {
    const raw = localStorage.getItem(StorageKey)
    if (raw === null) {
      return defaults
    }
    const stored = JSON.parse(raw) as Partial<Record<keyof AppSettings, object>>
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
    const output = { ...defaults.output, ...stored.output }
    output.encoder = toVideoEncoder(output.encoder)
    const video = { ...defaults.video, ...stored.video }
    video.previewScaling = 'Fit'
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
        dynamicBitrate: storedStream?.dynamicBitrate ?? true,
        bitrateKbps: storedStream?.bitrateKbps ?? defaults.stream.bitrateKbps,
        destinations
      },
      output,
      video,
      hotkeys: { ...defaults.hotkeys, ...stored.hotkeys },
      advanced: { ...defaults.advanced, ...stored.advanced }
    }
  } catch {
    return defaults
  }
}

function persist(settings: AppSettings): void {
  try {
    const sanitized = cloneSettings(settings)
    for (const destination of sanitized.stream.destinations) {
      destination.key = ''
    }
    localStorage.setItem(StorageKey, JSON.stringify(sanitized))
  } catch {
    return
  }
}

interface SettingsStoreState {
  current: AppSettings
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsStoreState => ({
    current: loadPersisted(createDefaultSettings())
  }),
  actions: {
    snapshot(): AppSettings {
      return cloneSettings(this.current)
    },
    replace(next: AppSettings): void {
      this.current = cloneSettings(next)
      persist(this.current)
    }
  }
})
