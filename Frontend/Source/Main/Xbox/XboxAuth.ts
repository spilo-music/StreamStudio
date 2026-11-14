import { Msal, TokenStore } from 'xal-node'
import UserTokenModule from 'xal-node/dist/lib/tokens/usertoken.js'
import type { IUserToken } from 'xal-node/dist/lib/tokens/usertoken.js'
import type { IDeviceCodeAuth, IDeviceCodeVerify } from 'xal-node/dist/msal.js'
import type MsalToken from 'xal-node/dist/lib/tokens/msaltoken.js'
import type StreamingToken from 'xal-node/dist/lib/tokens/streamingtoken.js'
import type XstsToken from 'xal-node/dist/lib/tokens/xststoken.js'
import type { XboxPendingLink } from '@Common/XboxContract'
import type { StreamHost, WebToken } from './XboxApi'

export interface XboxMsal {
  doDeviceCodeAuth(): Promise<IDeviceCodeAuth>
  doPollForDeviceCodeAuth(deviceCode: string, timeout?: number): Promise<IDeviceCodeVerify>
  getWebToken(): Promise<XstsToken>
  getGssvToken(): Promise<XstsToken>
  getStreamToken(userToken: string, offering: string): Promise<StreamingToken>
  getMsalToken(): Promise<MsalToken>
}

type UserTokenConstructor = new (data: IUserToken) => never

function userTokenClass(): UserTokenConstructor {
  const module = UserTokenModule as unknown as { default?: UserTokenConstructor }
  return module.default ?? (UserTokenModule as unknown as UserTokenConstructor)
}

export interface XboxTokenSource {
  webToken(): Promise<WebToken>
  streamHost(): Promise<StreamHost>
  connectToken(): Promise<string>
}

export interface XboxTokenVault {
  load(): Promise<IUserToken | undefined>
  save(token: IUserToken | undefined): Promise<void>
}

class MemoryTokenStore extends TokenStore {
  public constructor(
    private readonly persist: (token: IUserToken | undefined) => void,
    initial: IUserToken | undefined
  ) {
    super()
    if (initial !== undefined) {
      const Constructor = userTokenClass()
      this._userToken = new Constructor(initial)
    }
  }

  public override load(): boolean {
    return true
  }

  public override save(): void {
    this.persist(this._userToken?.data)
  }

  public override removeAll(): void {
    this._userToken = undefined
    this._sisuToken = undefined
    this._jwtKeys = undefined
    this.persist(undefined)
  }
}

export interface LinkHandle {
  pending: XboxPendingLink
  completed: Promise<void>
}

export class XboxAuthError extends Error {}

function withCode(uri: string, userCode: string): string {
  try {
    const url = new URL(uri)
    url.searchParams.set('otc', userCode)
    return url.toString()
  } catch {
    return uri
  }
}

const HostPrefix = /^https:\/\//

export class XboxAuth implements XboxTokenSource {
  private store: MemoryTokenStore
  private msal: XboxMsal
  private linkGeneration = 0
  private home: { host: string; gsToken: string; validUntil: number } | null = null

  public constructor(
    private readonly vault: XboxTokenVault,
    initial: IUserToken | undefined,
    private readonly now: () => number = Date.now,
    private readonly createMsal: (store: TokenStore) => XboxMsal = (store) => new Msal(store)
  ) {
    this.store = this.createStore(initial)
    this.msal = this.createMsal(this.store)
  }

  private createStore(initial: IUserToken | undefined): MemoryTokenStore {
    return new MemoryTokenStore((token) => {
      void this.vault.save(token).catch(() => undefined)
    }, initial)
  }

  public isLinked(): boolean {
    return this.store.getUserToken() !== undefined
  }

  public async startLink(): Promise<LinkHandle> {
    this.linkGeneration += 1
    const generation = this.linkGeneration
    const previousToken = this.store.getUserToken()?.data
    const code = await this.msal.doDeviceCodeAuth()
    const pending: XboxPendingLink = {
      userCode: code.user_code,
      verificationUri: withCode(code.verification_uri, code.user_code),
      expiresIn: code.expires_in
    }
    const completed = this.msal
      .doPollForDeviceCodeAuth(code.device_code, code.expires_in * 1000)
      .then(() => {
        if (generation !== this.linkGeneration) {
          this.store = this.createStore(previousToken)
          this.msal = this.createMsal(this.store)
          void this.vault.save(previousToken).catch(() => undefined)
          return
        }
        this.home = null
      })
    return { pending, completed }
  }

  public cancelLink(): void {
    this.linkGeneration += 1
  }

  public unlink(): void {
    this.linkGeneration += 1
    this.home = null
    this.store.removeAll()
  }

  public async webToken(): Promise<WebToken> {
    const token = await this.msal.getWebToken()
    const uhs = token.data.DisplayClaims.xui[0]?.uhs ?? ''
    if (uhs === '' || token.data.Token === '') {
      throw new XboxAuthError('Xbox sign-in did not return a usable token')
    }
    return { uhs, token: token.data.Token }
  }

  public async streamHost(): Promise<StreamHost> {
    if (this.home !== null && this.home.validUntil - 60_000 > this.now()) {
      return { host: this.home.host, gsToken: this.home.gsToken }
    }
    const gssv = await this.msal.getGssvToken()
    const home = await this.msal.getStreamToken(gssv.data.Token, 'xhome')
    const regions = home.data.offeringSettings.regions
    const region = regions.find((entry) => entry.isDefault) ?? regions[0]
    if (region === undefined || home.data.gsToken === '') {
      throw new XboxAuthError('Xbox streaming is not available for this account')
    }
    this.home = {
      host: region.baseUri.replace(HostPrefix, ''),
      gsToken: home.data.gsToken,
      validUntil: this.now() + home.data.durationInSeconds * 1000
    }
    return { host: this.home.host, gsToken: this.home.gsToken }
  }

  public async connectToken(): Promise<string> {
    const token = await this.msal.getMsalToken()
    return token.data.lpt
  }
}
