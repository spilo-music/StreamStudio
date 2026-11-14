import { defineStore } from 'pinia'
import type { XboxStatus } from '@Common/XboxContract'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'
import { t } from '@Renderer/Services/I18n'

interface XboxStoreState {
  status: XboxStatus | null
  subscription: Unsubscribe | null
  busy: boolean
}

export const useXboxStore = defineStore('xbox', {
  state: (): XboxStoreState => ({ status: null, subscription: null, busy: false }),
  getters: {
    linked: (state): boolean => state.status?.linked ?? false,
    consoles: (state) => state.status?.consoles ?? []
  },
  actions: {
    async initialize(): Promise<void> {
      if (this.subscription !== null) {
        return
      }
      const { desktop } = this.services
      this.subscription = desktop.onXboxChanged((status) => {
        this.status = status
      })
      try {
        this.status = await desktop.getXbox()
      } catch {
        this.status = null
      }
    },
    async link(): Promise<void> {
      if (this.busy) {
        return
      }
      this.busy = true
      try {
        await this.services.desktop.linkXbox()
      } catch (error) {
        useUiStore().notify(error instanceof Error ? error.message : t('Sign-in failed'), 'error')
      } finally {
        this.busy = false
      }
    },
    async cancel(): Promise<void> {
      await this.services.desktop.cancelXboxLink()
    },
    async unlink(): Promise<void> {
      await this.services.desktop.unlinkXbox()
    },
    async refresh(): Promise<void> {
      await this.services.desktop.refreshXbox()
    },
    sourceUrl(consoleId: string, quality: number, enhance: string): Promise<string> {
      return this.services.desktop.xboxSourceUrl(consoleId, quality, enhance)
    },
    dispose(): void {
      this.subscription?.()
      this.subscription = null
    }
  }
})
