import { capture, desktop } from '../Services/NativeStudio'
import { defineStore } from 'pinia'
import { toRaw } from 'vue'
import type { StreamPreparation } from '@Common/AccountContract'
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
import { providerOf, useAccountsStore } from './AccountsStore'
import { blocking, liveIssue, localChecks } from '@Renderer/Services/Preflight'
import type { PreflightIssue } from '@Renderer/Services/Preflight'
import { useAudioStore } from './AudioStore'
import { useConnectionStore } from './ConnectionStore'
import { useSourceStore } from './SourceStore'
import { useSettingsStore } from './SettingsStore'
import { useUiStore } from './UiStore'
import { t } from '@Renderer/Services/I18n'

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
    isRecording: (): boolean => capture.recording.value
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
      if (this.services.desktop === desktop) return true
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
    async preflight(): Promise<PreflightIssue[]> {
      const settings = useSettingsStore().current
      const accounts = useAccountsStore()
      const active = enabledDestinations(settings)
      const muted = (name: string): boolean | null =>
        useAudioStore().channels.find((channel) => channel.name === name)?.muted ?? null
      const issues = localChecks({
        engineConnected: useConnectionStore().isOnline,
        networkOnline: navigator.onLine,
        streaming: this.isStreaming,
        destinations: active,
        isLinked: (kind) => accounts.isLinked(kind),
        visibleSources: useSourceStore().entries.filter((entry) => entry.visible).length,
        microphoneMuted: muted('Microphone'),
        desktopMuted: muted('Desktop Audio'),
        bitrateKbps: settings.stream.bitrateKbps
      })
      if (blocking(issues)) {
        return issues
      }
      const live = await Promise.all(
        active
          .filter((destination) => accounts.isLinked(destination.kind))
          .map(async (destination) => {
            const status = await accounts.checkLive(destination.kind)
            return status === null ? null : liveIssue(destination, status)
          })
      )
      return [...issues, ...live.filter((issue): issue is PreflightIssue => issue !== null)]
    },
    async startFromHotkey(): Promise<void> {
      if (this.isStreaming || this.streamBusy) {
        return
      }
      const issues = await this.preflight()
      if (issues.length === 0) {
        await this.startStream()
      } else {
        useUiStore().openDialog('StartStream')
      }
    },
    async startStream(): Promise<void> {
      if (this.isStreaming) {
        return
      }
      if (!(await this.applySettings())) {
        return
      }
      const settings = useSettingsStore().current
      const active = enabledDestinations(settings)
      if (active.length === 0) {
        useUiStore().notify(t('Enable at least one destination in Settings, Streaming.'), 'error')
        return
      }
      const accounts = useAccountsStore()
      for (const destination of active) {
        const problem = validateDestination(destination, accounts.isLinked(destination.kind))
        if (problem !== null) {
          useUiStore().notify(`${destination.name}: ${problem}`, 'error')
          return
        }
      }
      const prepared = new Map<string, StreamPreparation>()
      await this.guard('streamBusy', async () => {
        for (const destination of active) {
          const provider = providerOf(destination.kind)
          if (provider === null || !accounts.isLinked(destination.kind)) {
            continue
          }
          try {
            prepared.set(
              destination.id,
              await this.services.desktop.prepareStream(provider, { ...toRaw(destination.info) })
            )
          } catch (error) {
            const reason = error instanceof Error ? error.message : 'Could not prepare the stream'
            useUiStore().notify(`${destination.name}: ${reason}`, 'error')
            return
          }
        }
        await this.services.ipcClient.request(
          'Stream.StartMulti',
          buildStartPayload(settings, prepared)
        )
      })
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
