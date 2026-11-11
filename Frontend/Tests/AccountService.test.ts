import { describe, expect, test } from 'bun:test'
import { AccountService } from '../Source/Main/Accounts/AccountService'
import { YouTubeClient } from '../Source/Main/Accounts/ProviderClients'
import { DefaultEndpoints } from '../Source/Main/Accounts/AccountTypes'
import type {
  SecretVault,
  StoredAccounts,
  StreamInfoInput
} from '../Source/Main/Accounts/AccountTypes'
import { loadOAuthConfig, parseOAuthConfig } from '../Source/Main/Accounts/OAuthConfig'

interface RecordedCall {
  url: string
  method: string
  body: string
  authorization: string
}

class MemoryVault implements SecretVault {
  public saved: StoredAccounts = {}

  public constructor(private readonly initial: StoredAccounts = {}) {}

  public load(): Promise<StoredAccounts> {
    return Promise.resolve(this.initial)
  }

  public save(accounts: StoredAccounts): Promise<void> {
    this.saved = accounts
    return Promise.resolve()
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

const info: StreamInfoInput = {
  title: 'Hello',
  category: 'Chess',
  categoryId: '743',
  description: 'desc',
  privacy: 'public'
}

function build(
  handler: (call: RecordedCall) => Response,
  vault: SecretVault,
  now: () => number = () => 1_000_000
): { service: AccountService; calls: RecordedCall[]; opened: string[] } {
  const calls: RecordedCall[] = []
  const opened: string[] = []
  const service = new AccountService({
    config: parseOAuthConfig(
      JSON.stringify({
        twitch: { clientId: 'tw' },
        youtube: { clientId: 'yt', clientSecret: 'secret' }
      })
    ),
    vault,
    fetcher: (url, init) => {
      const headers = new Headers(init?.headers)
      const call: RecordedCall = {
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : '',
        authorization: headers.get('Authorization') ?? ''
      }
      calls.push(call)
      return Promise.resolve(handler(call))
    },
    now,
    sleep: () => Promise.resolve(),
    openUrl: (url) => opened.push(url)
  })
  return { service, calls, opened }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve()
  }
}

describe('parseOAuthConfig', () => {
  test('treats the YouTube secret as optional and never keeps one for Twitch', () => {
    const config = parseOAuthConfig(
      JSON.stringify({
        twitch: { clientId: 'a', clientSecret: 'ignored' },
        youtube: { clientId: 'b' }
      })
    )
    expect(config.twitch).toEqual({ clientId: 'a' })
    expect(config.youtube).toEqual({ clientId: 'b' })
    const withSecret = parseOAuthConfig(
      JSON.stringify({ youtube: { clientId: 'b', clientSecret: 's' } })
    )
    expect(withSecret.youtube).toEqual({ clientId: 'b', clientSecret: 's' })
  })

  test('fills missing providers from later files', () => {
    const files: Record<string, string> = {
      user: '{"twitch":{"clientId":"mine"},"youtube":{"clientId":"","clientSecret":""}}',
      bundled:
        '{"twitch":{"clientId":"shipped"},"youtube":{"clientId":"yt","clientSecret":"secret"}}'
    }
    const config = loadOAuthConfig(['user', 'missing', 'bundled'], (path) => files[path] ?? null)
    expect(config.twitch).toEqual({ clientId: 'mine' })
    expect(config.youtube).toEqual({ clientId: 'yt', clientSecret: 'secret' })
  })

  test('survives garbage', () => {
    expect(parseOAuthConfig('not json')).toEqual({ twitch: null, youtube: null })
  })
})

describe('AccountService', () => {
  test('links a Twitch account through the device code flow', async () => {
    let polls = 0
    const vault = new MemoryVault()
    const { service, opened } = build((call) => {
      if (call.url.endsWith('/oauth2/device')) {
        return json({
          device_code: 'dc',
          user_code: 'ABCD',
          verification_uri: 'https://www.twitch.tv/activate',
          expires_in: 600,
          interval: 1
        })
      }
      if (call.url.endsWith('/oauth2/token')) {
        polls += 1
        return polls < 2
          ? json({ message: 'authorization_pending' }, 400)
          : json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 })
      }
      return json({ data: [{ id: '42', display_name: 'Streamer', login: 'streamer' }] })
    }, vault)
    await service.load()
    const pending = await service.link('twitch')
    expect(pending.userCode).toBe('ABCD')
    expect(opened).toEqual(['https://www.twitch.tv/activate'])
    await settle()
    const status = service.status().find((item) => item.provider === 'twitch')
    expect(status?.linked).toBe(true)
    expect(status?.displayName).toBe('Streamer')
    expect(status?.pending).toBeNull()
    expect(vault.saved.twitch?.refreshToken).toBe('rt')
  })

  test('reports a declined sign-in', async () => {
    const { service } = build((call) => {
      if (call.url.endsWith('/oauth2/device')) {
        return json({
          device_code: 'dc',
          user_code: 'ABCD',
          verification_uri: 'https://www.twitch.tv/activate',
          expires_in: 600,
          interval: 1
        })
      }
      return json({ message: 'access_denied' }, 400)
    }, new MemoryVault())
    await service.link('twitch')
    await settle()
    const status = service.status().find((item) => item.provider === 'twitch')
    expect(status?.linked).toBe(false)
    expect(status?.error).toContain('declined')
  })

  test('prepare refreshes an expired token and pushes the title and category', async () => {
    const vault = new MemoryVault({
      twitch: {
        accessToken: 'old',
        refreshToken: 'rt',
        expiresAt: 0,
        userId: '42',
        displayName: 'S'
      }
    })
    const { service, calls } = build((call) => {
      if (call.body.includes('grant_type=refresh_token')) {
        return json({ access_token: 'new', refresh_token: 'rt2', expires_in: 3600 })
      }
      if (call.url.includes('/streams/key')) {
        return json({ data: [{ stream_key: 'live_key' }] })
      }
      return json({}, 204)
    }, vault)
    await service.load()
    const prepared = await service.prepare('twitch', info)
    expect(prepared).toEqual({ url: 'rtmp://live.twitch.tv/app', key: 'live_key' })
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch?.authorization).toBe('Bearer new')
    expect(JSON.parse(patch?.body ?? '{}')).toEqual({ title: 'Hello', game_id: '743' })
    expect(vault.saved.twitch?.refreshToken).toBe('rt2')
  })

  test('drops the account when the refresh token is rejected', async () => {
    const vault = new MemoryVault({
      twitch: {
        accessToken: 'old',
        refreshToken: 'rt',
        expiresAt: 0,
        userId: '42',
        displayName: 'S'
      }
    })
    const { service } = build(() => json({ message: 'bad' }, 400), vault)
    await service.load()
    const failure = await service.prepare('twitch', info).then(
      () => null,
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(Error)
    expect(service.status().find((item) => item.provider === 'twitch')?.linked).toBe(false)
  })

  test('keeps the account when the token cannot be renewed because of a network or server problem', async () => {
    const account = {
      accessToken: 'old',
      refreshToken: 'rt',
      expiresAt: 0,
      userId: '42',
      displayName: 'S'
    }
    for (const failing of [
      () => json({ message: 'down' }, 503),
      () => Promise.reject(new Error('offline'))
    ]) {
      const vault = new MemoryVault({ twitch: account })
      const { service } = build((call) => {
        const result = failing()
        return call.url.includes('oauth2/token') ? (result as Response) : json({}, 204)
      }, vault)
      await service.load()
      const failure = await service.liveStatus('twitch').then(
        () => null,
        (error: unknown) => error
      )
      expect(failure).toBeInstanceOf(Error)
      expect(service.status().find((entry) => entry.provider === 'twitch')?.linked).toBe(true)
    }
  })

  test('asks Twitch whether the channel is live', async () => {
    const vault = new MemoryVault({
      twitch: {
        accessToken: 'tok',
        refreshToken: 'rt',
        expiresAt: 9_999_999_999,
        userId: '42',
        displayName: 'S'
      }
    })
    let live = true
    const { service, calls } = build(
      () => json({ data: live ? [{ title: 'Late show' }] : [] }),
      vault
    )
    await service.load()
    expect(await service.liveStatus('twitch')).toEqual({ live: true, detail: 'Late show' })
    live = false
    expect(await service.liveStatus('twitch')).toEqual({ live: false, detail: '' })
    expect(calls[0]?.url).toContain('/streams?user_id=42')
  })

  test('asks YouTube about active broadcasts and about video arriving on the stream key', async () => {
    const vault = new MemoryVault({
      youtube: {
        accessToken: 'tok',
        refreshToken: 'rt',
        expiresAt: 9_999_999_999,
        userId: 'UC1',
        displayName: 'Y'
      }
    })
    let scenario: 'broadcast' | 'stream' | 'free' = 'broadcast'
    const { service } = build((call) => {
      if (call.url.includes('/liveBroadcasts')) {
        return json({ items: scenario === 'broadcast' ? [{ snippet: { title: 'Weekly' } }] : [] })
      }
      return json({
        items: [{ status: { streamStatus: scenario === 'stream' ? 'active' : 'inactive' } }]
      })
    }, vault)
    await service.load()
    expect(await service.liveStatus('youtube')).toEqual({ live: true, detail: 'Weekly' })
    scenario = 'stream'
    const receiving = await service.liveStatus('youtube')
    expect(receiving.live).toBe(true)
    expect(receiving.detail).toContain('stream key')
    scenario = 'free'
    expect(await service.liveStatus('youtube')).toEqual({ live: false, detail: '' })
  })

  test('prepare fails when the account is not connected', async () => {
    const { service } = build(() => json({}), new MemoryVault())
    await service.load()
    const failure = await service.prepare('youtube', info).then(
      () => null,
      (error: unknown) => error
    )
    expect(String(failure)).toContain('not connected')
  })

  test('category search needs a linked account and two characters', async () => {
    const vault = new MemoryVault({
      twitch: {
        accessToken: 'at',
        refreshToken: 'rt',
        expiresAt: 9_999_999_999,
        userId: '42',
        displayName: 'S'
      }
    })
    const { service, calls } = build(
      () =>
        json({
          data: [
            {
              id: '743',
              name: 'Chess',
              box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/743_IGDB-52x72.jpg'
            }
          ]
        }),
      vault
    )
    await service.load()
    expect(await service.searchCategories('c')).toEqual([])
    expect(calls).toHaveLength(0)
    expect(await service.searchCategories('ches')).toEqual([
      {
        id: '743',
        name: 'Chess',
        imageUrl: 'https://static-cdn.jtvnw.net/ttv-boxart/743_IGDB-72x96.jpg'
      }
    ])
  })

  test('drops box art that is not hosted on the Twitch CDN', async () => {
    const vault = new MemoryVault({
      twitch: {
        accessToken: 'at',
        refreshToken: 'rt',
        expiresAt: 9_999_999_999,
        userId: '42',
        displayName: 'S'
      }
    })
    const { service } = build(
      () =>
        json({
          data: [{ id: '1', name: 'Evil', box_art_url: 'https://evil.example/a-52x72.jpg' }]
        }),
      vault
    )
    await service.load()
    expect(await service.searchCategories('evil')).toEqual([
      { id: '1', name: 'Evil', imageUrl: '' }
    ])
  })

  test('unlink forgets the account', async () => {
    const vault = new MemoryVault({
      twitch: { accessToken: 'at', refreshToken: 'rt', expiresAt: 1, userId: '1', displayName: 'S' }
    })
    const { service } = build(() => json({}), vault)
    await service.load()
    service.unlink('twitch')
    expect(service.status().find((item) => item.provider === 'twitch')?.linked).toBe(false)
    expect(vault.saved.twitch).toBeUndefined()
  })
})

describe('YouTube token requests', () => {
  function client(
    secret: string | undefined,
    handler: (call: RecordedCall) => Response
  ): { client: YouTubeClient; calls: RecordedCall[] } {
    const calls: RecordedCall[] = []
    const youtube = new YouTubeClient(
      secret === undefined ? { clientId: 'yt' } : { clientId: 'yt', clientSecret: secret },
      { ...DefaultEndpoints, tokenGateway: 'https://gateway.example.test/api/youtube' },
      (url, init) => {
        const call: RecordedCall = {
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : '',
          authorization: ''
        }
        calls.push(call)
        return Promise.resolve(handler(call))
      }
    )
    return { client: youtube, calls }
  }

  test('asks only for the scope that Google allows on devices', async () => {
    const { client: youtube, calls } = client(undefined, () =>
      json({ device_code: 'd', user_code: 'u', verification_url: 'https://www.google.com/device' })
    )
    await youtube.requestDeviceCode()
    const scope = new URLSearchParams(calls[0]?.body ?? '').get('scope')
    expect(scope).toBe('https://www.googleapis.com/auth/youtube')
  })

  test('goes through the gateway when the app holds no secret', async () => {
    const { client: youtube, calls } = client(undefined, () =>
      json({ access_token: 'a', refresh_token: 'r', expires_in: 3000 })
    )
    const outcome = await youtube.poll('device-code-123')
    expect(outcome.kind).toBe('done')
    expect(calls[0]?.url).toBe('https://gateway.example.test/api/youtube/token')
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ deviceCode: 'device-code-123' })
    await youtube.refresh('refresh-token-123')
    expect(calls[1]?.url).toBe('https://gateway.example.test/api/youtube/refresh')
    expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual({ refreshToken: 'refresh-token-123' })
    expect(calls.every((call) => !call.body.includes('client_secret'))).toBe(true)
  })

  test('talks to Google directly when a developer secret is configured', async () => {
    const { client: youtube, calls } = client('dev-secret', () =>
      json({ access_token: 'a', expires_in: 3000 })
    )
    await youtube.poll('device-code-123')
    expect(calls[0]?.url).toBe(`${DefaultEndpoints.googleOAuth}/token`)
    expect(calls[0]?.body).toContain('client_secret=dev-secret')
  })

  test('maps the gateway answers the same way as Google answers', async () => {
    const answers: Record<string, number> = {
      authorization_pending: 428,
      slow_down: 403,
      access_denied: 403,
      expired_token: 400
    }
    const kinds: string[] = []
    for (const [error, status] of Object.entries(answers)) {
      const { client: youtube } = client(undefined, () => json({ error }, status))
      kinds.push((await youtube.poll('device-code-123')).kind)
    }
    expect(kinds).toEqual(['pending', 'slow', 'denied', 'expired'])
    const { client: rejected } = client(undefined, () => json({ error: 'invalid_grant' }, 400))
    const failure = await rejected.refresh('refresh-token-123').then(
      () => null,
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain('expired')
  })
})
