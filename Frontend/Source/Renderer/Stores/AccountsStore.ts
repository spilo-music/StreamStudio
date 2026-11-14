import { defineStore } from 'pinia'
import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  LiveStatus
} from '@Common/AccountContract'
import type { DestinationKind } from '@Renderer/Models/SettingsModel'
import type { Unsubscribe } from '@Renderer/Services/IIpcClient'
import { useUiStore } from './UiStore'
import { t } from '@Renderer/Services/I18n'

interface AccountsStoreState {
  accounts: AccountStatus[]
  subscription: Unsubscribe | null
  busy: boolean
}

const CacheLimit = 40
const searchCache = new Map<string, CategoryMatch[]>()

export function providerOf(kind: DestinationKind): AccountProvider | null {
  return kind === 'twitch' || kind === 'youtube' ? kind : null
}

export const useAccountsStore = defineStore('accounts', {
  state: (): AccountsStoreState => ({ accounts: [], subscription: null, busy: false }),
  getters: {
    statusOf:
      (state) =>
      (kind: DestinationKind): AccountStatus | null => {
        const provider = providerOf(kind)
        return provider === null
          ? null
          : (state.accounts.find((account) => account.provider === provider) ?? null)
      },
    isLinked(): (kind: DestinationKind) => boolean {
      return (kind) => this.statusOf(kind)?.linked ?? false
    }
  },
  actions: {
    async initialize(): Promise<void> {
      if (this.subscription !== null) {
        return
      }
      const { desktop } = this.services
      this.subscription = desktop.onAccountsChanged((accounts) => {
        this.accounts = accounts
      })
      this.accounts = await desktop.getAccounts()
    },
    async link(kind: DestinationKind): Promise<void> {
      const provider = providerOf(kind)
      if (provider === null || this.busy) {
        return
      }
      this.busy = true
      try {
        await this.services.desktop.linkAccount(provider)
      } catch (error) {
        useUiStore().notify(error instanceof Error ? error.message : t('Sign-in failed'), 'error')
      } finally {
        this.busy = false
      }
    },
    async openConfig(): Promise<void> {
      await this.services.desktop.openOAuthConfig()
    },
    async cancel(kind: DestinationKind): Promise<void> {
      const provider = providerOf(kind)
      if (provider !== null) {
        await this.services.desktop.cancelAccountLink(provider)
      }
    },
    async searchCategories(query: string): Promise<CategoryMatch[]> {
      const key = query.trim().toLowerCase()
      const cached = searchCache.get(key)
      if (cached !== undefined) {
        return cached
      }
      try {
        const found = await this.services.desktop.searchCategories(query)
        if (found.length > 0) {
          if (searchCache.size >= CacheLimit) {
            const oldest = searchCache.keys().next()
            if (oldest.done !== true) {
              searchCache.delete(oldest.value)
            }
          }
          searchCache.set(key, found)
        }
        return found
      } catch {
        return []
      }
    },
    async checkLive(kind: DestinationKind): Promise<LiveStatus | null> {
      const provider = providerOf(kind)
      if (provider === null) {
        return null
      }
      try {
        return await this.services.desktop.checkLive(provider)
      } catch {
        return null
      }
    },
    async unlink(kind: DestinationKind): Promise<void> {
      const provider = providerOf(kind)
      if (provider !== null) {
        await this.services.desktop.unlinkAccount(provider)
      }
    },
    dispose(): void {
      this.subscription?.()
      this.subscription = null
    }
  }
})
