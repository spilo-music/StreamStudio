import { defineStore } from 'pinia'
import type { DestinationStatus, StreamState } from '@Protocol/ProtocolTypes'
import {
  buildStartPayload,
  validateDestination,
  enabledDestinations
} from '@Renderer/Services/Destinations'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import {
  buildOutputConfigure,
  buildRecordingPath,
  buildVideoConfigure
} from '@Renderer/Services/OutputPayloads'
import { useConnectionStore } from './ConnectionStore'
import { useSettingsStore } from './SettingsStore'
import { useUiStore } from './UiStore'

interface OutputStoreState {
  streamState: StreamState
  streamReason: string
  destinations: DestinationStatus[]
  recordingBusy: boolean
  streamBusy: boolean
  appliedVideo: string
  previewEpoch: number
  subscriptions: Unsubscribe[]
}

export const useOutputStore = defineStore('output', {
  state: (): OutputStoreState => ({
    streamState: 'Idle',
    streamReason: '',
    destinations: [],
    recordingBusy: false,
    streamBusy: false,
    appliedVideo: '',
    previewEpoch: 0,
    subscriptions: []
  }),
  getters: {
    isStreaming: (state): boolean =>
      state.streamState === 'Live' ||
      state.streamState === 'Starting' ||
      state.streamState === 'Reconnecting',
    isRecording: (): boolean => useConnectionStore().stats?.isRecording ?? false
  },
  actions: {
    initialize(): void {
      if (this.subscriptions.length > 0) {
        return
      }
      this.subscriptions.push(
        this.services.ipcClient.onEvent('Stream.StateChanged', (change) => {
          this.streamState = change.state
          this.streamReason = change.reason
        }),
        this.services.ipcClient.onEvent('Stream.DestinationsChanged', (change) => {
          this.destinations = change.destinations
        })
      )
    },
    async applySettings(): Promise<boolean> {
      const settings = useSettingsStore().current
      const { ipcClient } = this.services
      try {
        await ipcClient.request('Output.Configure', buildOutputConfigure(settings))
        const video = buildVideoConfigure(settings)
        const key = JSON.stringify(video)
        if (key !== this.appliedVideo) {
          const applied = await ipcClient.request('Video.Configure', video, { timeoutMs: 30000 })
          this.appliedVideo = key
          if (applied.previewReset) {
            this.previewEpoch += 1
          }
        }
        return true
      } catch (error) {
        useUiStore().reportError(error)
        return false
      }
    },
    resetApplied(): void {
      this.appliedVideo = ''
    },
    async startStream(): Promise<void> {
      if (!(await this.applySettings())) {
        return
      }
      const settings = useSettingsStore().current
      const active = enabledDestinations(settings)
      if (active.length === 0) {
        useUiStore().notify('Enable at least one destination in Settings, Streaming.', 'error')
        return
      }
      for (const destination of active) {
        const problem = validateDestination(destination)
        if (problem !== null) {
          useUiStore().notify(`${destination.name}: ${problem}`, 'error')
          return
        }
      }
      const payload = buildStartPayload(settings)
      await this.guard('streamBusy', () =>
        this.services.ipcClient.request('Stream.StartMulti', payload)
      )
    },
    async stopStream(): Promise<void> {
      await this.guard('streamBusy', () => this.services.ipcClient.request('Stream.Stop', {}))
    },
    async toggleStream(): Promise<void> {
      if (!this.isStreaming) {
        useUiStore().openDialog('StartStream')
        return
      }
      if (useSettingsStore().current.general.confirmStopStreaming) {
        useUiStore().openDialog('ConfirmStopStream')
        return
      }
      await this.stopStream()
    },
    async startRecording(): Promise<void> {
      if (!(await this.applySettings())) {
        return
      }
      const path = buildRecordingPath(useSettingsStore().current, new Date())
      await this.guard('recordingBusy', () =>
        this.services.ipcClient.request('Recording.Start', { path })
      )
    },
    async stopRecording(): Promise<void> {
      await this.guard('recordingBusy', () => this.services.ipcClient.request('Recording.Stop', {}))
    },
    async toggleRecording(): Promise<void> {
      if (this.isRecording) {
        await this.stopRecording()
      } else {
        await this.startRecording()
      }
    },
    async guard(
      flag: 'streamBusy' | 'recordingBusy',
      operation: () => Promise<unknown>
    ): Promise<void> {
      if (this[flag]) {
        return
      }
      this[flag] = true
      try {
        await operation()
      } catch (error) {
        useUiStore().reportError(error)
      } finally {
        this[flag] = false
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
