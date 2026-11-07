import { defineStore } from 'pinia'
import type { StreamState } from '@Protocol/ProtocolTypes'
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
      const { stream } = useSettingsStore().current
      await this.guard('streamBusy', () =>
        this.services.ipcClient.request('Stream.Start', {
          protocol: stream.protocol,
          url: stream.url,
          key: stream.key,
          bitrateKbps: stream.bitrateKbps
        })
      )
    },
    async stopStream(): Promise<void> {
      await this.guard('streamBusy', () => this.services.ipcClient.request('Stream.Stop', {}))
    },
    async toggleStream(): Promise<void> {
      if (!this.isStreaming) {
        await this.startStream()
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
