import { createHash, randomBytes } from 'node:crypto'
import { AccountError } from './AccountTypes'
import type {
  CategoryMatch,
  LiveStatus,
  Endpoints,
  ProviderConfig,
  StoredAccount,
  StreamInfoInput,
  StreamPreparation
} from './AccountTypes'

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface DeviceCode {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export interface TokenSet {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export type PollOutcome =
  | { kind: 'pending' }
  | { kind: 'slow' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'done'; tokens: TokenSet }

const DeviceGrant = 'urn:ietf:params:oauth:grant-type:device_code'
const TwitchScopes = 'channel:read:stream_key channel:manage:broadcast'
export const TwitchRedirectUri = 'http://localhost'
const YouTubeScopes = 'https://www.googleapis.com/auth/youtube'

function form(values: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values).toString()
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json()
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function number(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function tokensFrom(body: Record<string, unknown>, previousRefresh = ''): TokenSet {
  const accessToken = text(body['access_token'])
  if (accessToken === '') {
    throw new AccountError('The sign-in server did not return an access token')
  }
  return {
    accessToken,
    refreshToken: text(body['refresh_token']) || previousRefresh,
    expiresIn: number(body['expires_in'], 3600)
  }
}

export class TemporaryAccountError extends AccountError {}

function refreshFailure(status: number, platform: string): AccountError {
  if (status === 400 || status === 401 || status === 403) {
    return new AccountError(`The ${platform} sign-in expired, connect the account again`)
  }
  return new TemporaryAccountError(
    `${platform} could not renew the sign-in right now (${String(status)}), try again in a moment`
  )
}

const BoxArtHost = 'static-cdn.jtvnw.net'

function boxArt(raw: string): string {
  if (raw === '') {
    return ''
  }
  try {
    const url = new URL(raw.replace('{width}x{height}', '72x96'))
    if (url.protocol !== 'https:' || url.hostname !== BoxArtHost) {
      return ''
    }
    url.pathname = url.pathname.replace(/-\d+x\d+(\.\w+)$/, '-72x96$1')
    return url.toString()
  } catch {
    return ''
  }
}

export class TwitchClient {
  public constructor(
    private readonly config: ProviderConfig,
    private readonly endpoints: Endpoints,
    private readonly fetcher: Fetcher
  ) {}

  public authorizeUrl(state: string): string {
    const query = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: TwitchRedirectUri,
      response_type: 'code',
      scope: TwitchScopes,
      state
    })
    return `${this.endpoints.twitchId}/oauth2/authorize?${query.toString()}`
  }

  private gatewayRequest(
    kind: 'token' | 'refresh',
    body: Record<string, string>
  ): Promise<Response> {
    return this.fetcher(`${this.endpoints.twitchGateway}/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  }

  public async exchange(code: string): Promise<TokenSet> {
    const response = await this.gatewayRequest('token', { code })
    const body = await readJson(response)
    if (!response.ok) {
      throw new AccountError(
        `Twitch refused the sign-in: ${text(body['message']) || String(response.status)}`
      )
    }
    return tokensFrom(body)
  }

  public async refresh(refreshToken: string): Promise<TokenSet> {
    const response = await this.gatewayRequest('refresh', { refreshToken })
    const body = await readJson(response)
    if (!response.ok) {
      throw refreshFailure(response.status, 'Twitch')
    }
    return tokensFrom(body, refreshToken)
  }

  private headers(token: string): Record<string, string> {
    return { Authorization: `Bearer ${token}`, 'Client-Id': this.config.clientId }
  }

  public async liveStatus(account: StoredAccount, token: string): Promise<LiveStatus> {
    const response = await this.fetcher(
      `${this.endpoints.twitchApi}/streams?user_id=${encodeURIComponent(account.userId)}`,
      { headers: this.headers(token) }
    )
    const body = await readJson(response)
    if (!response.ok || !Array.isArray(body['data'])) {
      throw new AccountError('Could not ask Twitch whether the channel is live')
    }
    const first = body['data'][0] as Record<string, unknown> | undefined
    return first === undefined
      ? { live: false, detail: '' }
      : { live: true, detail: text(first['title']) }
  }

  public async identity(token: string): Promise<{ id: string; name: string }> {
    const response = await this.fetcher(`${this.endpoints.twitchApi}/users`, {
      headers: this.headers(token)
    })
    const body = await readJson(response)
    const first = Array.isArray(body['data'])
      ? (body['data'][0] as Record<string, unknown> | undefined)
      : undefined
    if (!response.ok || first === undefined) {
      throw new AccountError('Could not read the Twitch account')
    }
    return { id: text(first['id']), name: text(first['display_name']) || text(first['login']) }
  }

  public async prepare(
    account: StoredAccount,
    token: string,
    info: StreamInfoInput
  ): Promise<StreamPreparation> {
    const keyResponse = await this.fetcher(
      `${this.endpoints.twitchApi}/streams/key?broadcaster_id=${encodeURIComponent(account.userId)}`,
      { headers: this.headers(token) }
    )
    const keyBody = await readJson(keyResponse)
    const entry = Array.isArray(keyBody['data'])
      ? (keyBody['data'][0] as Record<string, unknown> | undefined)
      : undefined
    const key = text(entry?.['stream_key'])
    if (!keyResponse.ok || key === '') {
      throw new AccountError('Could not get the Twitch stream key')
    }
    const update: Record<string, string> = {}
    if (info.title.trim() !== '') {
      update['title'] = info.title.trim()
    }
    if (info.categoryId !== '') {
      update['game_id'] = info.categoryId
    }
    if (Object.keys(update).length > 0) {
      const patch = await this.fetcher(
        `${this.endpoints.twitchApi}/channels?broadcaster_id=${encodeURIComponent(account.userId)}`,
        {
          method: 'PATCH',
          headers: { ...this.headers(token), 'Content-Type': 'application/json' },
          body: JSON.stringify(update)
        }
      )
      if (!patch.ok) {
        throw new AccountError('Twitch did not accept the title or category')
      }
    }
    return { url: 'rtmp://live.twitch.tv/app', key }
  }

  public async searchCategories(token: string, query: string): Promise<CategoryMatch[]> {
    const response = await this.fetcher(
      `${this.endpoints.twitchApi}/search/categories?first=8&query=${encodeURIComponent(query)}`,
      { headers: this.headers(token) }
    )
    const body = await readJson(response)
    if (!response.ok || !Array.isArray(body['data'])) {
      return []
    }
    return body['data']
      .map((item) => item as Record<string, unknown>)
      .map((item) => ({
        id: text(item['id']),
        name: text(item['name']),
        imageUrl: boxArt(text(item['box_art_url']))
      }))
      .filter((item) => item.id !== '' && item.name !== '')
  }
}

export interface Pkce {
  verifier: string
  challenge: string
}

export function createPkce(): Pkce {
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

export class YouTubeClient {
  public constructor(
    private readonly config: ProviderConfig,
    private readonly endpoints: Endpoints,
    private readonly fetcher: Fetcher
  ) {}

  public get hasBrowserSignIn(): boolean {
    return (this.config.desktopClientId ?? '') !== ''
  }

  public authorizeUrl(state: string, challenge: string, redirectUri: string): string {
    const query = new URLSearchParams({
      client_id: this.config.desktopClientId ?? '',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: YouTubeScopes,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent'
    })
    return `${this.endpoints.googleAuth}?${query.toString()}`
  }

  public async exchange(code: string, verifier: string, redirectUri: string): Promise<TokenSet> {
    const response = await this.fetcher(`${this.endpoints.tokenGateway}/desktop/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, codeVerifier: verifier, redirectUri })
    })
    const body = await readJson(response)
    if (!response.ok) {
      throw new AccountError(
        `Google sign-in failed: ${text(body['error_description']) || text(body['error']) || String(response.status)}`
      )
    }
    return tokensFrom(body)
  }

  public async requestDeviceCode(): Promise<DeviceCode> {
    const response = await this.fetcher(
      `${this.endpoints.googleOAuth}/device/code`,
      form({ client_id: this.config.clientId, scope: YouTubeScopes })
    )
    const body = await readJson(response)
    if (!response.ok || text(body['device_code']) === '') {
      throw new AccountError(
        `Google refused the sign-in request: ${text(body['error']) || String(response.status)}`
      )
    }
    return {
      deviceCode: text(body['device_code']),
      userCode: text(body['user_code']),
      verificationUri: text(body['verification_url']),
      expiresIn: number(body['expires_in'], 1800),
      interval: number(body['interval'], 5)
    }
  }

  private tokenRequest(kind: 'poll' | 'refresh', value: string): Promise<Response> {
    const secret = this.config.clientSecret ?? ''
    if (secret !== '') {
      return this.fetcher(
        `${this.endpoints.googleOAuth}/token`,
        form(
          kind === 'poll'
            ? {
                client_id: this.config.clientId,
                client_secret: secret,
                device_code: value,
                grant_type: DeviceGrant
              }
            : {
                client_id: this.config.clientId,
                client_secret: secret,
                refresh_token: value,
                grant_type: 'refresh_token'
              }
        )
      )
    }
    return this.fetcher(`${this.endpoints.tokenGateway}/${kind === 'poll' ? 'token' : 'refresh'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kind === 'poll' ? { deviceCode: value } : { refreshToken: value })
    })
  }

  public async poll(deviceCode: string): Promise<PollOutcome> {
    const response = await this.tokenRequest('poll', deviceCode)
    const body = await readJson(response)
    if (response.ok) {
      return { kind: 'done', tokens: tokensFrom(body) }
    }
    const error = text(body['error'])
    if (error === 'authorization_pending') {
      return { kind: 'pending' }
    }
    if (error === 'slow_down') {
      return { kind: 'slow' }
    }
    if (error === 'access_denied') {
      return { kind: 'denied' }
    }
    if (error === 'expired_token') {
      return { kind: 'expired' }
    }
    throw new AccountError(
      `Google sign-in failed: ${text(body['error_description']) || error || String(response.status)}`
    )
  }

  public async refresh(refreshToken: string, via?: 'desktop'): Promise<TokenSet> {
    const response =
      via === 'desktop'
        ? await this.fetcher(`${this.endpoints.tokenGateway}/desktop/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken })
          })
        : await this.tokenRequest('refresh', refreshToken)
    const body = await readJson(response)
    if (!response.ok) {
      throw refreshFailure(response.status, 'Google')
    }
    return tokensFrom(body, refreshToken)
  }

  private headers(token: string): Record<string, string> {
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  }

  public async identity(token: string): Promise<{ id: string; name: string }> {
    const response = await this.fetcher(
      `${this.endpoints.googleApi}/channels?part=snippet&mine=true`,
      {
        headers: this.headers(token)
      }
    )
    const body = await readJson(response)
    const first = Array.isArray(body['items'])
      ? (body['items'][0] as Record<string, unknown> | undefined)
      : undefined
    if (!response.ok || first === undefined) {
      throw new AccountError('No YouTube channel was found on this Google account')
    }
    const snippet = (first['snippet'] ?? {}) as Record<string, unknown>
    return { id: text(first['id']), name: text(snippet['title']) }
  }

  private async call(
    token: string,
    path: string,
    init: RequestInit = {}
  ): Promise<Record<string, unknown>> {
    const response = await this.fetcher(`${this.endpoints.googleApi}${path}`, {
      ...init,
      headers: { ...this.headers(token), ...(init.headers as Record<string, string> | undefined) }
    })
    const body = await readJson(response)
    if (!response.ok) {
      const error = (body['error'] ?? {}) as Record<string, unknown>
      throw new AccountError(`YouTube: ${text(error['message']) || String(response.status)}`)
    }
    return body
  }

  public async liveStatus(token: string): Promise<LiveStatus> {
    const broadcasts = await this.call(
      token,
      '/liveBroadcasts?part=snippet&broadcastStatus=active&maxResults=5'
    )
    const active = Array.isArray(broadcasts['items'])
      ? (broadcasts['items'] as Array<Record<string, unknown>>)
      : []
    if (active.length > 0) {
      const snippet = (active[0]?.['snippet'] ?? {}) as Record<string, unknown>
      return { live: true, detail: text(snippet['title']) }
    }
    const streams = await this.call(token, '/liveStreams?part=status&mine=true&maxResults=25')
    const receiving = Array.isArray(streams['items'])
      ? (streams['items'] as Array<Record<string, unknown>>).some(
          (item) =>
            text(((item['status'] ?? {}) as Record<string, unknown>)['streamStatus']) === 'active'
        )
      : false
    return receiving
      ? { live: true, detail: 'Video is already arriving on your stream key' }
      : { live: false, detail: '' }
  }

  private async findReusableBroadcast(token: string): Promise<string | null> {
    const listed = await this.call(
      token,
      '/liveBroadcasts?part=status&broadcastStatus=upcoming&mine=true&maxResults=25'
    )
    const items = Array.isArray(listed['items'])
      ? (listed['items'] as Array<Record<string, unknown>>)
      : []
    const reusableLifeCycles = ['created', 'ready', 'testStarting', 'testing']
    const reusable = items.find((item) => {
      const status = (item['status'] ?? {}) as Record<string, unknown>
      return reusableLifeCycles.includes(text(status['lifeCycleStatus']))
    })
    return reusable === undefined ? null : text(reusable['id']) || null
  }

  public async prepare(token: string, info: StreamInfoInput): Promise<StreamPreparation> {
    const listed = await this.call(token, '/liveStreams?part=snippet,cdn&mine=true&maxResults=25')
    const items = Array.isArray(listed['items'])
      ? (listed['items'] as Array<Record<string, unknown>>)
      : []
    let stream = items.find(
      (item) => text(((item['cdn'] ?? {}) as Record<string, unknown>)['ingestionType']) === 'rtmp'
    )
    if (stream === undefined) {
      stream = await this.call(token, '/liveStreams?part=snippet,cdn', {
        method: 'POST',
        body: JSON.stringify({
          snippet: { title: 'StreamStudio' },
          cdn: { ingestionType: 'rtmp', resolution: 'variable', frameRate: 'variable' }
        })
      })
    }
    const cdn = (stream['cdn'] ?? {}) as Record<string, unknown>
    const ingestion = (cdn['ingestionInfo'] ?? {}) as Record<string, unknown>
    const streamId = text(stream['id'])
    const address = text(ingestion['ingestionAddress'])
    const key = text(ingestion['streamName'])
    if (streamId === '' || address === '' || key === '') {
      throw new AccountError('YouTube did not return a stream key')
    }
    const snippet = {
      title: info.title.trim() === '' ? 'Live stream' : info.title.trim(),
      description: info.description,
      scheduledStartTime: new Date().toISOString()
    }
    const status = { privacyStatus: info.privacy, selfDeclaredMadeForKids: false }
    const contentDetails = {
      enableAutoStart: true,
      enableAutoStop: true,
      enableDvr: info.latency !== 'ultraLow',
      latencyPreference: info.latency
    }
    const reusableId = await this.findReusableBroadcast(token)
    const broadcast =
      reusableId === null
        ? await this.call(token, '/liveBroadcasts?part=snippet,status,contentDetails', {
            method: 'POST',
            body: JSON.stringify({ snippet, status, contentDetails })
          })
        : await this.call(token, '/liveBroadcasts?part=snippet,status,contentDetails', {
            method: 'PUT',
            body: JSON.stringify({ id: reusableId, snippet, status, contentDetails })
          })
    const broadcastId = text(broadcast['id'])
    if (broadcastId === '') {
      throw new AccountError('YouTube did not create the broadcast')
    }
    await this.call(
      token,
      `/liveBroadcasts/bind?id=${encodeURIComponent(broadcastId)}&part=id,contentDetails&streamId=${encodeURIComponent(streamId)}`,
      { method: 'POST' }
    )
    return { url: address, key }
  }
}
