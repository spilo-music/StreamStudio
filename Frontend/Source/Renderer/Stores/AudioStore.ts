import { defineStore } from 'pinia'
import type {
  AudioChannelInfo,
  AudioDeviceInfo,
  AudioFilterInfo,
  AudioLevel
} from '@Protocol/ProtocolTypes'
import { anyFilterEnabled, FilterDescriptions, VoicePreset } from '@Renderer/Services/AudioFilters'
import type { FilterKind } from '@Renderer/Services/AudioFilters'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'

interface AudioStoreState {
  channels: AudioChannelInfo[]
  devices: AudioDeviceInfo[]
  levels: Record<string, AudioLevel>
  filters: Record<string, AudioFilterInfo[]>
  filterTimers: Record<string, ReturnType<typeof setTimeout>>
  subscriptions: Unsubscribe[]
}

const FilterSendDelayMs = 150

export const useAudioStore = defineStore('audio', {
  state: (): AudioStoreState => ({
    channels: [],
    devices: [],
    levels: {},
    filters: {},
    filterTimers: {},
    subscriptions: []
  }),
  getters: {
    filtersActive:
      (state) =>
      (name: string): boolean =>
        anyFilterEnabled(state.filters[name] ?? [])
  },
  actions: {
    async loadFilters(name: string): Promise<void> {
      try {
        this.filters[name] = (
          await this.services.ipcClient.request('Audio.GetFilters', { name })
        ).filters
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async loadAllFilters(): Promise<void> {
      await Promise.all(this.channels.map((channel) => this.loadFilters(channel.name)))
    },
    setFilter(
      name: string,
      kind: FilterKind,
      enabled: boolean,
      values: Record<string, unknown>
    ): void {
      const list = this.filters[name] ?? []
      const found = list.find((filter) => filter.kind === kind)
      const merged = {
        ...(typeof found?.values === 'object' &&
        found.values !== null &&
        !Array.isArray(found.values)
          ? (found.values as Record<string, unknown>)
          : {}),
        ...values
      }
      if (found === undefined) {
        list.push({ kind, enabled, values: merged as AudioFilterInfo['values'] })
        this.filters[name] = list
      } else {
        found.enabled = enabled
        found.values = merged as AudioFilterInfo['values']
      }
      const slot = `${name}\n${kind}`
      const pending = this.filterTimers[slot]
      if (pending !== undefined) {
        clearTimeout(pending)
      }
      this.filterTimers[slot] = setTimeout(() => {
        Reflect.deleteProperty(this.filterTimers, slot)
        void this.sendFilter(name, kind, enabled, merged)
      }, FilterSendDelayMs)
    },
    async sendFilter(
      name: string,
      kind: FilterKind,
      enabled: boolean,
      values: Record<string, unknown>
    ): Promise<void> {
      try {
        await this.services.ipcClient.request('Audio.SetFilter', {
          name,
          kind,
          enabled,
          values: values as AudioFilterInfo['values']
        })
      } catch (error) {
        useUiStore().reportError(error)
        await this.loadFilters(name)
      }
    },
    applyVoicePreset(name: string): void {
      for (const kind of Object.keys(VoicePreset) as FilterKind[]) {
        const preset = VoicePreset[kind]
        this.setFilter(name, kind, preset.enabled, preset.values)
      }
    },
    disableFilters(name: string): void {
      for (const description of FilterDescriptions) {
        this.setFilter(name, description.kind, false, {})
      }
    },
    initialize(): void {
      if (this.subscriptions.length > 0) {
        return
      }
      this.subscriptions.push(
        this.services.ipcClient.onEvent('Audio.LevelsUpdated', (update) => {
          const next: Record<string, AudioLevel> = {}
          for (const level of update.levels) {
            next[level.name] = level
          }
          this.levels = next
        })
      )
    },
    clearLevels(): void {
      this.levels = {}
    },
    async refresh(): Promise<void> {
      try {
        this.channels = (await this.services.ipcClient.request('Audio.List', {})).channels
        await this.loadDevices()
        await this.loadAllFilters()
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async refreshChannels(): Promise<void> {
      try {
        this.channels = (await this.services.ipcClient.request('Audio.List', {})).channels
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async toggleMonitoring(name: string): Promise<void> {
      const channel = this.channels.find((candidate) => candidate.name === name)
      if (channel === undefined) {
        return
      }
      const enabled = !channel.monitoring
      channel.monitoring = enabled
      try {
        await this.services.ipcClient.request('Audio.SetMonitoring', { name, enabled })
      } catch (error) {
        channel.monitoring = !enabled
        useUiStore().reportError(error)
      }
    },
    async setSyncOffset(name: string, offsetMs: number): Promise<void> {
      const channel = this.channels.find((candidate) => candidate.name === name)
      if (channel === undefined) {
        return
      }
      const previous = channel.syncOffsetMs
      channel.syncOffsetMs = offsetMs
      try {
        await this.services.ipcClient.request('Audio.SetSyncOffset', { name, offsetMs })
      } catch (error) {
        channel.syncOffsetMs = previous
        useUiStore().reportError(error)
      }
    },
    async loadDevices(): Promise<void> {
      try {
        this.devices = (await this.services.ipcClient.request('Audio.ListDevices', {})).devices
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async setDevice(name: string, deviceId: string): Promise<void> {
      const channel = this.channels.find((candidate) => candidate.name === name)
      if (channel === undefined) {
        return
      }
      const previous = channel.deviceId
      channel.deviceId = deviceId
      try {
        await this.services.ipcClient.request('Audio.SetDevice', { name, deviceId })
      } catch (error) {
        channel.deviceId = previous
        useUiStore().reportError(error)
      }
    },
    async setVolume(name: string, volume: number): Promise<void> {
      const channel = this.channels.find((candidate) => candidate.name === name)
      if (channel === undefined) {
        return
      }
      const previous = channel.volume
      channel.volume = volume
      try {
        await this.services.ipcClient.request('Audio.SetVolume', { name, volume })
      } catch (error) {
        channel.volume = previous
        useUiStore().reportError(error)
      }
    },
    async toggleMuted(name: string): Promise<void> {
      const channel = this.channels.find((candidate) => candidate.name === name)
      if (channel === undefined) {
        return
      }
      const muted = !channel.muted
      channel.muted = muted
      try {
        await this.services.ipcClient.request('Audio.SetMuted', { name, muted })
      } catch (error) {
        channel.muted = !muted
        useUiStore().reportError(error)
      }
    },
    dispose(): void {
      for (const unsubscribe of this.subscriptions) {
        unsubscribe()
      }
      this.subscriptions = []
    }
  }
})
