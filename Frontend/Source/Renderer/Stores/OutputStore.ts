import { defineStore } from 'pinia'
import type { StreamState } from '@Protocol/ProtocolTypes'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useConnectionStore } from './ConnectionStore'
import { useSettingsStore } from './SettingsStore'
import { useUiStore } from './UiStore'

interface OutputStoreState {
  streamState: StreamState
  streamReason: string
  recordingBusy: boolean
  streamBusy: boolean
  subscriptions: Unsubscribe[]
}

export const useOutputStore = defineStore('output', {
  state: (): OutputStoreState => ({
    streamState: 'Idle',
    streamReason: '',
    recordingBusy: false,
    streamBusy: false,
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
    async startStream(): Promise<void> {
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
      const { output } = useSettingsStore().current
      await this.guard('recordingBusy', () =>
        this.services.ipcClient.request('Recording.Start', { path: output.recordingPath })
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
