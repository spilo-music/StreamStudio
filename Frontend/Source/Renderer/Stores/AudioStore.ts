import { defineStore } from 'pinia'
import type { AudioChannelInfo, AudioDeviceInfo, AudioLevel } from '@Protocol/ProtocolTypes'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'

interface AudioStoreState {
  channels: AudioChannelInfo[]
  devices: AudioDeviceInfo[]
  levels: Record<string, AudioLevel>
  subscriptions: Unsubscribe[]
}

export const useAudioStore = defineStore('audio', {
  state: (): AudioStoreState => ({
    channels: [],
    devices: [],
    levels: {},
    subscriptions: []
  }),
  actions: {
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
      channel.volume = volume
      try {
        await this.services.ipcClient.request('Audio.SetVolume', { name, volume })
      } catch (error) {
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
