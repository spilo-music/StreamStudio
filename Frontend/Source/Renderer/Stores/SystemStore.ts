import { defineStore } from 'pinia'
import type { HardwareInfo, NetworkProgress, NetworkResult } from '@Common/SystemContract'

export type ProbePhase = 'idle' | 'hardware' | 'network' | 'done' | 'error'

interface SystemStoreState {
  phase: ProbePhase
  progress: NetworkProgress | null
  hardware: HardwareInfo | null
  network: NetworkResult | null
  error: string
}

export const useSystemStore = defineStore('system', {
  state: (): SystemStoreState => ({
    phase: 'idle',
    progress: null,
    hardware: null,
    network: null,
    error: ''
  }),
  actions: {
    async run(): Promise<void> {
      const { desktop } = this.services
      this.phase = 'hardware'
      this.progress = null
      this.network = null
      this.error = ''
      const unsubscribe = desktop.onNetworkProgress((progress) => {
        this.progress = progress
      })
      try {
        this.hardware = await desktop.getHardware()
        this.phase = 'network'
        this.network = await desktop.measureNetwork()
        this.phase = 'done'
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'The test failed'
        this.phase = 'error'
      } finally {
        unsubscribe()
      }
    },
    async cancel(): Promise<void> {
      if (this.phase === 'network') {
        await this.services.desktop.cancelNetworkTest()
      }
      this.phase = 'idle'
    },
    reset(): void {
      this.phase = 'idle'
      this.progress = null
      this.error = ''
    }
  }
})
