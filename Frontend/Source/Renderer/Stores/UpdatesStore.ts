import { defineStore } from 'pinia'
import type { UpdateStatus, WhatsNew } from '@Common/UpdateContract'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'
import { t } from '@Renderer/Services/I18n'

interface UpdatesStoreState {
  status: UpdateStatus | null
  subscription: Unsubscribe | null
  announced: string
  whatsNew: WhatsNew | null
}

export const useUpdatesStore = defineStore('updates', {
  state: (): UpdatesStoreState => ({
    status: null,
    subscription: null,
    announced: '',
    whatsNew: null
  }),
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
    async showWhatsNew(): Promise<void> {
      try {
        this.whatsNew = await this.services.desktop.getWhatsNew()
      } catch {
        this.whatsNew = null
      }
      if (this.whatsNew !== null) {
        useUiStore().openDialog('WhatsNew')
      }
    },
    async dismissWhatsNew(): Promise<void> {
      this.whatsNew = null
      useUiStore().closeDialog()
      try {
        await this.services.desktop.dismissWhatsNew()
      } catch {
        return
      }
    },
    announce(status: UpdateStatus): void {
      if (status.phase === 'ready' && this.announced !== status.availableVersion) {
        this.announced = status.availableVersion
        useUiStore().notify(
          t('Version {version} is ready. Install it from Settings, General.', {
            version: status.availableVersion
          }),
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
    },
    dispose(): void {
      this.subscription?.()
      this.subscription = null
    }
  }
})
