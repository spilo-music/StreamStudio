import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app, ipcMain, safeStorage, shell } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import { secureBaseUrl } from '../Updates/UpdateConfig'
import { AccountService } from './AccountService'
import { AuthWindows } from './AuthWindow'
import { startLoopbackRedirect } from './LoopbackRedirect'
import { TwitchRedirectUri } from './ProviderClients'
import { DefaultEndpoints } from './AccountTypes'
import type { AccountProvider, SecretVault, StoredAccounts, StreamInfoInput } from './AccountTypes'
import { loadOAuthConfig } from './OAuthConfig'
import { TikTokSession } from './TikTokSession'
import { mt } from '../MainI18n'

const VaultFile = 'accounts.bin'

class EncryptedVault implements SecretVault {
  public constructor(private readonly path: string) {}

  public async load(): Promise<StoredAccounts> {
    try {
      if (!existsSync(this.path) || !(await safeStorage.isAsyncEncryptionAvailable())) {
        return {}
      }
      const decrypted = await safeStorage.decryptStringAsync(readFileSync(this.path))
      const parsed: unknown = JSON.parse(decrypted.result)
      return typeof parsed === 'object' && parsed !== null ? parsed : {}
    } catch {
      return {}
    }
  }

  public async save(accounts: StoredAccounts): Promise<void> {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      return
    }
    await mkdir(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.tmp`
    await writeFile(temporary, await safeStorage.encryptStringAsync(JSON.stringify(accounts)))
    await rename(temporary, this.path)
  }
}

function readIfPresent(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

function isProvider(value: unknown): value is AccountProvider {
  return value === 'twitch' || value === 'youtube' || value === 'tiktok'
}

function isInfo(value: unknown): value is StreamInfoInput {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record['title'] === 'string' &&
    typeof record['category'] === 'string' &&
    typeof record['categoryId'] === 'string' &&
    typeof record['description'] === 'string' &&
    (record['privacy'] === 'public' ||
      record['privacy'] === 'unlisted' ||
      record['privacy'] === 'private') &&
    (record['latency'] === 'normal' ||
      record['latency'] === 'low' ||
      record['latency'] === 'ultraLow')
  )
}

function gatewayEndpoints(
  gateway: string | undefined
): Pick<typeof DefaultEndpoints, 'tokenGateway' | 'twitchGateway'> {
  if (gateway === undefined || gateway === '') {
    return {
      tokenGateway: DefaultEndpoints.tokenGateway,
      twitchGateway: DefaultEndpoints.twitchGateway
    }
  }
  const base = secureBaseUrl(gateway).replace(/\/$/, '')
  return { tokenGateway: base, twitchGateway: base.replace(/\/youtube$/, '/twitch') }
}

export class AccountsBridge {
  private readonly service: AccountService
  private readonly windows = new AuthWindows()

  public constructor(notify: (channel: string, payload: unknown) => void) {
    const candidates = [
      process.env['STREAMSTUDIO_OAUTH_FILE'] ?? '',
      join(app.getPath('userData'), 'oauth.local.json'),
      join(process.resourcesPath, 'oauth.default.json'),
      join(app.getAppPath(), '..', 'oauth.local.json'),
      join(app.getAppPath(), 'oauth.local.json')
    ].filter((candidate) => candidate !== '')
    const config = loadOAuthConfig(candidates, readIfPresent)
    const gateway = process.env['STREAMSTUDIO_GATEWAY_URL']
    this.service = new AccountService({
      config,
      endpoints: {
        ...DefaultEndpoints,
        ...gatewayEndpoints(gateway)
      },
      tiktok: new TikTokSession(),
      vault: new EncryptedVault(join(app.getPath('userData'), VaultFile)),
      fetcher: (url, init) => fetch(url, init),
      onChange: () => {
        const status = this.service.status()
        for (const entry of status) {
          if (entry.pending === null) {
            this.windows.close(entry.provider)
          }
        }
        notify(BridgeChannels.AccountsChanged, status)
      },
      openUrl: (url) => {
        void shell.openExternal(url)
      },
      receiveRedirect: () =>
        startLoopbackRedirect({
          title: 'StreamStudio',
          done: mt('You are signed in. You can close this tab and go back to StreamStudio.'),
          failed: mt('The sign-in did not finish. You can close this tab and try again.')
        }),
      authorize: (provider, url) =>
        new Promise<string | null>((resolve) => {
          this.windows.show({
            key: provider,
            url,
            title: mt('Connect Twitch'),
            dismissed: () => {
              resolve(null)
              this.service.cancel(provider)
            },
            intercept: { prefix: TwitchRedirectUri, handle: resolve }
          })
        })
    })
  }

  public register(): void {
    const ready = this.service.load()
    ipcMain.handle(BridgeChannels.AccountsGet, async () => {
      await ready
      return this.service.status()
    })
    ipcMain.handle(BridgeChannels.AccountsLink, (_event, provider: unknown) => {
      if (!isProvider(provider)) {
        throw new Error('Unknown platform')
      }
      return this.service.link(provider)
    })
    ipcMain.handle(BridgeChannels.AccountsOpenConfig, () => {
      const path = join(app.getPath('userData'), 'oauth.local.json')
      if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(
          path,
          JSON.stringify(
            {
              twitch: { clientId: '' },
              youtube: { clientId: '', clientSecret: '', desktopClientId: '' }
            },
            null,
            2
          ) + '\n'
        )
      }
      shell.showItemInFolder(path)
    })
    ipcMain.handle(BridgeChannels.AccountsCancel, (_event, provider: unknown) => {
      if (isProvider(provider)) {
        this.service.cancel(provider)
      }
    })
    ipcMain.handle(BridgeChannels.AccountsUnlink, (_event, provider: unknown) => {
      if (isProvider(provider)) {
        this.service.unlink(provider)
      }
    })
    ipcMain.handle(BridgeChannels.AccountsPrepare, (_event, provider: unknown, info: unknown) => {
      if (!isProvider(provider) || !isInfo(info)) {
        throw new Error('Invalid request')
      }
      return ready.then(() => this.service.prepare(provider, info))
    })
    ipcMain.handle(BridgeChannels.AccountsLive, (_event, provider: unknown) => {
      if (!isProvider(provider)) {
        throw new Error('Unknown platform')
      }
      return ready.then(() => this.service.liveStatus(provider))
    })
    ipcMain.handle(BridgeChannels.AccountsSearch, (_event, query: unknown) =>
      typeof query === 'string' ? this.service.searchCategories(query) : []
    )
  }
}
