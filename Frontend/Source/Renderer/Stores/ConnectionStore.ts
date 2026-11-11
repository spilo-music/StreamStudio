import { defineStore } from 'pinia'
import type { SupervisorStatus } from '@Common/BridgeContract'
import type { StatsSnapshot, SystemGetInfoResponse } from '@Protocol/ProtocolTypes'
import type { ConnectionState, Unsubscribe } from '@Renderer/Services/IIpcClient'
import { appendSample, sampleFrom } from '@Renderer/Services/StreamHealth'
import type { HealthSample } from '@Renderer/Services/StreamHealth'

interface ConnectionStoreState {
  connection: ConnectionState
  supervisor: SupervisorStatus | null
  stats: StatsSnapshot | null
  health: HealthSample[]
  backendInfo: SystemGetInfoResponse | null
  subscriptions: Unsubscribe[]
}

export const useConnectionStore = defineStore('connection', {
  state: (): ConnectionStoreState => ({
    connection: 'Disconnected',
    supervisor: null,
    stats: null,
    health: [],
    backendInfo: null,
    subscriptions: []
  }),
  getters: {
    isOnline: (state): boolean => state.connection === 'Connected'
  },
  actions: {
    async initialize(): Promise<void> {
      if (this.subscriptions.length > 0) {
        return
      }
      const { ipcClient, desktop } = this.services
      this.subscriptions.push(
        ipcClient.onStateChange((state) => {
          this.connection = state
          if (state === 'Connected') {
            void this.loadBackendInfo()
          } else {
            this.stats = null
          }
        }),
        ipcClient.onEvent('Stats.Updated', (snapshot) => {
          this.stats = snapshot
          this.health =
            snapshot.streamState === 'Live' || snapshot.streamState === 'Reconnecting'
              ? appendSample(this.health, sampleFrom(snapshot, Date.now()))
              : []
        }),
        desktop.onSupervisorStatus((status) => {
          this.supervisor = status
          if (status.state === 'Running') {
            ipcClient.retryNow()
          }
        })
      )
      this.supervisor = await desktop.getSupervisorStatus()
      ipcClient.connect()
    },
    async loadBackendInfo(): Promise<void> {
      this.backendInfo = await this.services.ipcClient.request('System.GetInfo', {})
    },
    dispose(): void {
      for (const unsubscribe of this.subscriptions) {
        unsubscribe()
      }
      this.subscriptions = []
      this.services.ipcClient.disconnect()
    }
  }
})
