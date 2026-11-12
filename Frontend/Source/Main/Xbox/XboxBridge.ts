import { existsSync, readFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app, ipcMain, safeStorage } from 'electron'
import type { IUserToken } from 'xal-node/dist/lib/tokens/usertoken.js'
import { BridgeChannels } from '@Common/BridgeContract'
import { AuthWindows } from '../Accounts/AuthWindow'
import { isQuality, PlayerServer } from './PlayerServer'
import { XboxApi } from './XboxApi'
import { XboxAuth } from './XboxAuth'
import type { XboxTokenVault } from './XboxAuth'
import { XboxService } from './XboxService'
import { mt } from '../MainI18n'

class EncryptedTokenVault implements XboxTokenVault {
  public constructor(private readonly path: string) {}

  public async load(): Promise<IUserToken | undefined> {
    try {
      if (!existsSync(this.path) || !(await safeStorage.isAsyncEncryptionAvailable())) {
        return undefined
      }
      const decrypted = await safeStorage.decryptStringAsync(readFileSync(this.path))
      const parsed: unknown = JSON.parse(decrypted.result)
      return typeof parsed === 'object' && parsed !== null ? (parsed as IUserToken) : undefined
    } catch {
      return undefined
    }
  }

  public async save(token: IUserToken | undefined): Promise<void> {
    if (token === undefined) {
      await writeFile(this.path, Buffer.alloc(0)).catch(() => undefined)
      return
    }
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      return
    }
    await mkdir(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.tmp`
    await writeFile(temporary, await safeStorage.encryptStringAsync(JSON.stringify(token)))
    await rename(temporary, this.path)
  }
}

export class XboxBridge {
  private readonly server: PlayerServer
  private service: XboxService | null = null
  private readonly windows = new AuthWindows()
  private ready: Promise<XboxService> | null = null

  public constructor(private readonly notify: (channel: string, payload: unknown) => void) {
    this.server = new PlayerServer(
      {
        openSession: async (consoleId, quality) => {
          await (await this.requireService()).openSession(consoleId, quality)
        },
        exchangeSdp: async (offer) => (await this.requireService()).exchangeSdp(offer),
        exchangeIce: async (candidates) => (await this.requireService()).exchangeIce(candidates),
        closeSession: async () => {
          await this.service?.closeSession()
        }
      },
      join(app.getAppPath(), 'Dist', 'XboxPlayer')
    )
  }

  private requireService(): Promise<XboxService> {
    if (this.ready === null) {
      throw new Error('Xbox support is not ready yet')
    }
    return this.ready
  }

  private async create(): Promise<XboxService> {
    await this.server.start()
    const vault = new EncryptedTokenVault(join(app.getPath('userData'), 'xbox.bin'))
    const auth = new XboxAuth(vault, await vault.load())
    const service = new XboxService({
      api: new XboxApi((url, init) => fetch(url, init)),
      auth,
      playerUrl: () => this.server.baseUrl(),
      onChange: () => {
        const status = service.status()
        if (status.pending === null) {
          this.windows.close('xbox')
        }
        this.notify(BridgeChannels.XboxChanged, status)
      },
      openUrl: (url) => {
        this.windows.show({
          key: 'xbox',
          url,
          title: mt('Connect Xbox'),
          dismissed: () => {
            service.cancelLink()
          }
        })
      }
    })
    this.service = service
    if (auth.isLinked()) {
      void service.refresh()
    }
    return service
  }

  public register(): void {
    this.ready = this.create()
    ipcMain.handle(BridgeChannels.XboxGet, async () => (await this.requireService()).status())
    ipcMain.handle(BridgeChannels.XboxLink, async () => {
      await (await this.requireService()).link()
    })
    ipcMain.handle(BridgeChannels.XboxCancel, async () => {
      ;(await this.requireService()).cancelLink()
    })
    ipcMain.handle(BridgeChannels.XboxUnlink, async () => {
      await (await this.requireService()).unlink()
    })
    ipcMain.handle(BridgeChannels.XboxRefresh, async () => {
      await (await this.requireService()).refresh()
    })
    ipcMain.handle(
      BridgeChannels.XboxSourceUrl,
      async (_event, consoleId: unknown, quality: unknown, enhance: unknown) => {
        await this.requireService()
        if (
          typeof consoleId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,64}$/.test(consoleId) ||
          !isQuality(quality) ||
          (enhance !== 'off' && enhance !== 'light' && enhance !== 'strong')
        ) {
          throw new Error('Invalid Xbox source request')
        }
        return `${this.server.baseUrl()}?console=${encodeURIComponent(consoleId)}&quality=${String(quality)}&enhance=${enhance}`
      }
    )
  }

  public async dispose(): Promise<void> {
    await this.service?.closeSession()
    await this.server.stop()
  }
}
