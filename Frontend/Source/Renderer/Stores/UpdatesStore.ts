import { defineStore } from 'pinia'
import type { UpdateStatus } from '@Common/UpdateContract'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'

interface UpdatesStoreState {
  status: UpdateStatus | null
  subscription: Unsubscribe | null
  announced: string
}

export const useUpdatesStore = defineStore('updates', {
  state: (): UpdatesStoreState => ({ status: null, subscription: null, announced: '' }),
  getters: {
    ready: (state): boolean => state.status?.phase === 'ready'
  },
  actions: {
    async initialize(): Promise<void> {
      if (this.subscription !== null) {
        return
      }
      const { desktop } = this.services
      this.subscription = desktop.onUpdatesChanged((status) => {
        this.status = status
        this.announce(status)
      })
      try {
        this.status = await desktop.getUpdates()
        if (this.status.lastResult !== '') {
          useUiStore().notify(this.status.lastResult, 'info')
        }
      } catch {
        this.status = null
      }
    },
    announce(status: UpdateStatus): void {
      if (status.phase === 'ready' && this.announced !== status.availableVersion) {
        this.announced = status.availableVersion
        useUiStore().notify(
          `Version ${status.availableVersion} is ready. Install it from Settings, General.`,
          'info'
        )
      }
    },
    async check(): Promise<void> {
      try {
        this.status = await this.services.desktop.checkForUpdates()
      } catch (error) {
        useUiStore().reportError(error)
      }
    },
    async setAutomatic(enabled: boolean): Promise<void> {
      try {
        await this.services.desktop.setUpdateChecks(enabled)
      } catch {
        return
      }
    },
    async apply(): Promise<void> {
      try {
        await this.services.desktop.applyUpdate()
      } catch (error) {
        useUiStore().reportError(error)
      }
    }
  }
})
