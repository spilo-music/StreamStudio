import { randomUUID } from 'node:crypto'
import { AccountError, DefaultEndpoints } from './AccountTypes'
import type {
  AccountProvider,
  AccountStatus,
  CategoryMatch,
  Endpoints,
  LiveStatus,
  OAuthConfig,
  PendingLink,
  SecretVault,
  StoredAccount,
  StoredAccounts,
  StreamInfoInput,
  StreamPreparation,
  TikTokProvider
} from './AccountTypes'
import { createPkce, TemporaryAccountError, TwitchClient, YouTubeClient } from './ProviderClients'
import type { DeviceCode, Fetcher, PollOutcome, TokenSet } from './ProviderClients'

export interface RedirectSession {
  redirectUri: string
  result: Promise<string | null>
  close: () => void
}

export interface AccountServiceOptions {
  config: OAuthConfig
  vault: SecretVault
  fetcher: Fetcher
  endpoints?: Endpoints
  now?: () => number
  sleep?: (milliseconds: number) => Promise<void>
  onChange?: () => void
  openUrl?: (url: string, provider: AccountProvider) => void
  authorize?: (provider: AccountProvider, url: string) => Promise<string | null>
  receiveRedirect?: () => Promise<RedirectSession>
  tiktok?: TikTokProvider
}

interface PendingState {
  link: PendingLink
  cancelled: boolean
  error: string
  dispose?: () => void
}

const ExpirySkewMs = 60_000
const Providers: readonly AccountProvider[] = ['twitch', 'youtube', 'tiktok']
const NeverExpires = Number.MAX_SAFE_INTEGER
const PlatformNames: Record<AccountProvider, string> = {
  twitch: 'Twitch',
  youtube: 'YouTube',
  tiktok: 'TikTok'
}

export class AccountService {
  private accounts: StoredAccounts = {}
  private readonly pending = new Map<AccountProvider, PendingState>()
  private readonly errors = new Map<AccountProvider, string>()
  private readonly twitch: TwitchClient | null
  private readonly youtube: YouTubeClient | null
  private readonly now: () => number
  private readonly sleep: (milliseconds: number) => Promise<void>

  public constructor(private readonly options: AccountServiceOptions) {
    const endpoints = options.endpoints ?? DefaultEndpoints
    this.twitch =
      options.config.twitch === null
        ? null
        : new TwitchClient(options.config.twitch, endpoints, options.fetcher)
    this.youtube =
      options.config.youtube === null
        ? null
        : new YouTubeClient(options.config.youtube, endpoints, options.fetcher)
    this.now = options.now ?? Date.now
    this.sleep =
      options.sleep ??
      ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)))
  }

  public async load(): Promise<void> {
    this.accounts = await this.options.vault.load()
    this.changed()
  }

  public status(): AccountStatus[] {
    return Providers.map((provider) => {
      const account = this.accounts[provider]
      const pending = this.pending.get(provider)
      return {
        provider,
        configured:
          provider === 'tiktok'
            ? this.options.tiktok !== undefined
            : this.client(provider) !== null,
        linked: account !== undefined,
        displayName: account?.displayName ?? '',
        pending: pending === undefined || pending.cancelled ? null : pending.link,
        error: this.errors.get(provider) ?? pending?.error ?? ''
      }
    })
  }

  private client(provider: AccountProvider): TwitchClient | YouTubeClient | null {
    if (provider === 'tiktok') {
      return null
    }
    return provider === 'twitch' ? this.twitch : this.youtube
  }

  private changed(): void {
    this.options.onChange?.()
  }

  private persist(): void {
    void this.options.vault.save(this.accounts).catch(() => undefined)
  }

  public async link(provider: AccountProvider): Promise<PendingLink> {
    if (provider === 'tiktok') {
      return this.linkTikTok()
    }
    const client = this.client(provider)
    if (client === null) {
      throw new AccountError('Add the client ID to oauth.local.json first')
    }
    this.cancel(provider)
    this.errors.delete(provider)
    if (client instanceof TwitchClient) {
      return this.linkInWindow(provider, client)
    }
    if (client.hasBrowserSignIn && this.options.receiveRedirect !== undefined) {
      return this.linkInBrowser(provider, client, this.options.receiveRedirect)
    }
    const code: DeviceCode = await client.requestDeviceCode()
    const state: PendingState = {
      link: {
        userCode: code.userCode,
        verificationUri: code.verificationUri,
        expiresIn: code.expiresIn
      },
      cancelled: false,
      error: ''
    }
    this.pending.set(provider, state)
    this.changed()
    if (code.verificationUri.startsWith('https://')) {
      this.options.openUrl?.(code.verificationUri, provider)
    }
    void this.waitForApproval(provider, client, code, state)
    return state.link
  }

  private linkTikTok(): PendingLink {
    const tiktok = this.options.tiktok
    if (tiktok === undefined) {
      throw new AccountError('Signing in is not available here')
    }
    this.cancel('tiktok')
    this.errors.delete('tiktok')
    const state: PendingState = {
      link: { userCode: '', verificationUri: '', expiresIn: 600 },
      cancelled: false,
      error: '',
      dispose: () => {
        tiktok.cancel()
      }
    }
    this.pending.set('tiktok', state)
    this.changed()
    void this.finishTikTokLink(tiktok, state)
    return state.link
  }

  private async finishTikTokLink(tiktok: TikTokProvider, state: PendingState): Promise<void> {
    try {
      const identity = await tiktok.signIn()
      if (state.cancelled || identity === null) {
        return
      }
      this.accounts = {
        ...this.accounts,
        tiktok: {
          accessToken: '',
          refreshToken: '',
          expiresAt: NeverExpires,
          userId: identity.id,
          displayName: identity.name
        }
      }
      this.persist()
      this.pending.delete('tiktok')
    } catch (error) {
      state.error = error instanceof Error ? error.message : 'Sign-in failed'
    } finally {
      if (this.pending.get('tiktok') === state) {
        if (state.error !== '') {
          this.errors.set('tiktok', state.error)
        }
        this.pending.delete('tiktok')
      }
      this.changed()
    }
  }

  private linkInWindow(provider: AccountProvider, client: TwitchClient): PendingLink {
    const authorize = this.options.authorize
    if (authorize === undefined) {
      throw new AccountError('Signing in is not available here')
    }
    const nonce = randomUUID()
    const url = client.authorizeUrl(nonce)
    const state: PendingState = {
      link: { userCode: '', verificationUri: url, expiresIn: 600 },
      cancelled: false,
      error: ''
    }
    this.pending.set(provider, state)
    this.changed()
    void this.finishRedirectLink({
      provider,
      client,
      platform: 'Twitch',
      state,
      nonce,
      redirected: authorize(provider, url),
      exchange: (code) => client.exchange(code)
    })
    return state.link
  }

  private async linkInBrowser(
    provider: AccountProvider,
    client: YouTubeClient,
    receiveRedirect: () => Promise<RedirectSession>
  ): Promise<PendingLink> {
    const session = await receiveRedirect()
    const nonce = randomUUID()
    const pkce = createPkce()
    const url = client.authorizeUrl(nonce, pkce.challenge, session.redirectUri)
    const state: PendingState = {
      link: { userCode: '', verificationUri: url, expiresIn: 600 },
      cancelled: false,
      error: '',
      dispose: session.close
    }
    this.pending.set(provider, state)
    this.changed()
    this.options.openUrl?.(url, provider)
    void this.finishRedirectLink({
      provider,
      client,
      platform: 'Google',
      state,
      nonce,
      redirected: session.result,
      exchange: (code) => client.exchange(code, pkce.verifier, session.redirectUri),
      via: 'desktop'
    })
    return state.link
  }

  private async finishRedirectLink(options: {
    provider: AccountProvider
    client: TwitchClient | YouTubeClient
    platform: string
    state: PendingState
    nonce: string
    redirected: Promise<string | null>
    exchange: (code: string) => Promise<TokenSet>
    via?: 'desktop'
  }): Promise<void> {
    const { provider, client, platform, state, nonce, redirected, exchange, via } = options
    try {
      const target = await redirected
      if (state.cancelled || target === null) {
        return
      }
      const query = new URL(target).searchParams
      if (query.get('error') !== null) {
        state.error =
          query.get('error') === 'access_denied'
            ? 'The sign-in was declined'
            : `${platform} refused the sign-in: ${query.get('error_description') ?? query.get('error') ?? ''}`
        return
      }
      const code = query.get('code') ?? ''
      if (query.get('state') !== nonce || code === '') {
        state.error = 'The sign-in answer was not valid, try again'
        return
      }
      await this.complete(provider, client, await exchange(code), via)
      this.pending.delete(provider)
    } catch (error) {
      state.error = error instanceof Error ? error.message : 'Sign-in failed'
    } finally {
      state.dispose?.()
      if (this.pending.get(provider) === state) {
        if (state.error !== '') {
          this.errors.set(provider, state.error)
        }
        this.pending.delete(provider)
      }
      this.changed()
    }
  }

  private async waitForApproval(
    provider: AccountProvider,
    client: YouTubeClient,
    code: DeviceCode,
    state: PendingState
  ): Promise<void> {
    const deadline = this.now() + code.expiresIn * 1000
    let interval = Math.max(1, code.interval) * 1000
    try {
      while (!state.cancelled && this.now() < deadline) {
        await this.sleep(interval)
        if (this.isCancelled(state)) {
          return
        }
        const outcome: PollOutcome = await client.poll(code.deviceCode)
        if (outcome.kind === 'slow') {
          interval += 5000
        } else if (outcome.kind === 'denied') {
          state.error = 'The sign-in was declined'
          return
        } else if (outcome.kind === 'expired') {
          state.error = 'The code expired, try again'
          return
        } else if (outcome.kind === 'done') {
          await this.complete(provider, client, outcome.tokens)
          this.pending.delete(provider)
          return
        }
      }
      if (!state.cancelled) {
        state.error = 'The code expired, try again'
      }
    } catch (error) {
      state.error = error instanceof Error ? error.message : 'Sign-in failed'
    } finally {
      if (this.pending.get(provider) === state && state.error !== '') {
        this.errors.set(provider, state.error)
        this.pending.delete(provider)
      }
      this.changed()
    }
  }

  private isCancelled(state: PendingState): boolean {
    return state.cancelled
  }

  private async complete(
    provider: AccountProvider,
    client: TwitchClient | YouTubeClient,
    tokens: TokenSet,
    via?: 'desktop'
  ): Promise<void> {
    const identity = await client.identity(tokens.accessToken)
    const account: StoredAccount = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: this.now() + tokens.expiresIn * 1000,
      userId: identity.id,
      displayName: identity.name,
      ...(via === undefined ? {} : { via })
    }
    this.accounts = { ...this.accounts, [provider]: account }
    this.persist()
  }

  public cancel(provider: AccountProvider): void {
    const state = this.pending.get(provider)
    if (state !== undefined) {
      state.cancelled = true
      state.dispose?.()
      this.pending.delete(provider)
      this.changed()
    }
  }

  public unlink(provider: AccountProvider): void {
    this.cancel(provider)
    this.accounts = Object.fromEntries(
      Object.entries(this.accounts).filter(([key]) => key !== provider)
    )
    this.errors.delete(provider)
    if (provider === 'tiktok') {
      void this.options.tiktok?.signOut()
    }
    this.persist()
    this.changed()
  }

  private async freshAccount(provider: AccountProvider): Promise<StoredAccount> {
    const account = this.accounts[provider]
    const client = this.client(provider)
    if (account === undefined || client === null) {
      throw new AccountError(`The ${PlatformNames[provider]} account is not connected`)
    }
    if (account.expiresAt - ExpirySkewMs > this.now()) {
      return account
    }
    try {
      const tokens =
        client instanceof YouTubeClient
          ? await client.refresh(account.refreshToken, account.via)
          : await client.refresh(account.refreshToken)
      const renewed: StoredAccount = {
        ...account,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: this.now() + tokens.expiresIn * 1000
      }
      this.accounts = { ...this.accounts, [provider]: renewed }
      this.persist()
      return renewed
    } catch (error) {
      if (error instanceof AccountError && !(error instanceof TemporaryAccountError)) {
        this.unlink(provider)
      }
      throw error
    }
  }

  public async prepare(
    provider: AccountProvider,
    info: StreamInfoInput
  ): Promise<StreamPreparation> {
    if (provider === 'tiktok') {
      return this.prepareTikTok()
    }
    const account = await this.freshAccount(provider)
    if (provider === 'twitch' && this.twitch !== null) {
      return this.twitch.prepare(account, account.accessToken, info)
    }
    if (this.youtube !== null) {
      return this.youtube.prepare(account.accessToken, info)
    }
    throw new AccountError('This platform is not configured')
  }

  private async prepareTikTok(): Promise<StreamPreparation> {
    const tiktok = this.options.tiktok
    if (tiktok === undefined || this.accounts.tiktok === undefined) {
      throw new AccountError('The TikTok account is not connected')
    }
    if (!(await tiktok.isSignedIn())) {
      this.unlink('tiktok')
      throw new AccountError('The TikTok sign-in expired, connect the account again')
    }
    const prepared = await tiktok.fetchStream()
    if (prepared === null) {
      throw new AccountError(
        'TikTok did not give a stream key. Open TikTok LIVE, press Go LIVE there, and try again'
      )
    }
    return prepared
  }

  public async liveStatus(provider: AccountProvider): Promise<LiveStatus> {
    if (provider === 'tiktok') {
      return { live: false, detail: '' }
    }
    const account = await this.freshAccount(provider)
    if (provider === 'twitch' && this.twitch !== null) {
      return this.twitch.liveStatus(account, account.accessToken)
    }
    if (this.youtube !== null) {
      return this.youtube.liveStatus(account.accessToken)
    }
    throw new AccountError('This platform is not configured')
  }

  public async searchCategories(query: string): Promise<CategoryMatch[]> {
    if (this.twitch === null || this.accounts.twitch === undefined || query.trim().length < 2) {
      return []
    }
    const account = await this.freshAccount('twitch')
    return this.twitch.searchCategories(account.accessToken, query.trim())
  }
}
