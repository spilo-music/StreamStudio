import { defineStore } from 'pinia'
import { toVideoEncoder } from '@Renderer/Services/OutputPayloads'
import { createDefaultSettings } from '@Renderer/Models/SettingsModel'
import type { AppSettings } from '@Renderer/Models/SettingsModel'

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
    const output = { ...defaults.output, ...stored.output }
    output.encoder = toVideoEncoder(output.encoder)
    const video = { ...defaults.video, ...stored.video }
    video.previewScaling = 'Fit'
    if (output.recordingQuality === 'Same as stream') {
      output.recordingQuality = 'High Quality'
    }
    return {
      general: { ...defaults.general, ...stored.general },
      stream: { ...defaults.stream, ...stored.stream, key: '' },
      output,
      audio: { ...defaults.audio, ...stored.audio },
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
    sanitized.stream.key = ''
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
