import { describe, expect, test } from 'bun:test'
import { AccountService } from '../Source/Main/Accounts/AccountService'
import type { RedirectSession } from '../Source/Main/Accounts/AccountService'
import { DefaultEndpoints } from '../Source/Main/Accounts/AccountTypes'
import type { SecretVault, StoredAccounts } from '../Source/Main/Accounts/AccountTypes'
import { startLoopbackRedirect } from '../Source/Main/Accounts/LoopbackRedirect'
import { parseOAuthConfig } from '../Source/Main/Accounts/OAuthConfig'

interface Call {
  url: string
  body: string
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

const configText = JSON.stringify({
  twitch: { clientId: 'tw' },
  youtube: { clientId: 'device', desktopClientId: 'desktop' }
})

const tokens = { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }

function handler(calls: Call[], exchangeStatus = 200) {
  return (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, body: typeof init?.body === 'string' ? init.body : '' })
    if (url.endsWith('/desktop/token')) {
      return Promise.resolve(exchangeStatus === 200 ? json(tokens) : json({ error: 'bad' }, 400))
    }
    if (url.endsWith('/desktop/refresh')) {
      return Promise.resolve(json({ access_token: 'renewed', expires_in: 3600 }))
    }
    if (url.includes('/channels?')) {
      return Promise.resolve(json({ items: [{ id: 'UC1', snippet: { title: 'My Channel' } }] }))
    }
    return Promise.resolve(json({}, 404))
  }
}

function session(): {
  session: RedirectSession
  deliver: (query: string) => void
  closed: () => boolean
} {
  let deliver: (value: string | null) => void = () => undefined
  let closed = false
  const result = new Promise<string | null>((resolve) => {
    deliver = resolve
  })
  return {
    session: {
      redirectUri: 'http://127.0.0.1:53211',
      result,
      close: () => {
        closed = true
        deliver(null)
      }
    },
    deliver: (query) => {
      deliver(`http://127.0.0.1:53211/${query}`)
    },
    closed: () => closed
  }
}

function build(
  calls: Call[],
  receive: () => Promise<RedirectSession>,
  vault: SecretVault = new MemoryVault(),
  exchangeStatus = 200
): { service: AccountService; opened: string[] } {
  const opened: string[] = []
  const service = new AccountService({
    config: parseOAuthConfig(configText),
    vault,
    fetcher: handler(calls, exchangeStatus),
    now: () => 1_000_000,
    openUrl: (url) => opened.push(url),
    receiveRedirect: receive
  })
  return { service, opened }
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('YouTube sign-in through the browser', () => {
  test('opens Google in the browser with PKCE and the loopback address, then links without a typed code', async () => {
    const calls: Call[] = []
    const fake = session()
    const vault = new MemoryVault()
    const { service, opened } = build(calls, () => Promise.resolve(fake.session), vault)
    await service.load()

    const link = await service.link('youtube')
    expect(link.userCode).toBe('')
    const url = new URL(opened[0] ?? '')
    expect(`${url.origin}${url.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('client_id')).toBe('desktop')
    expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:53211')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/youtube')
    expect(service.status().find((entry) => entry.provider === 'youtube')?.pending).not.toBeNull()

    fake.deliver(`?code=4%2F0AbCdEf&state=${url.searchParams.get('state') ?? ''}`)
    await settle()

    const exchange = calls.find((call) => call.url.endsWith('/desktop/token'))
    const sent = JSON.parse(exchange?.body ?? '{}') as Record<string, string>
    expect(sent['code']).toBe('4/0AbCdEf')
    expect(sent['redirectUri']).toBe('http://127.0.0.1:53211')
    expect((sent['codeVerifier'] ?? '').length).toBeGreaterThanOrEqual(43)
    expect(url.searchParams.get('code_challenge')).not.toBe(sent['codeVerifier'])

    const status = service.status().find((entry) => entry.provider === 'youtube')
    expect(status?.linked).toBe(true)
    expect(status?.displayName).toBe('My Channel')
    expect(status?.pending).toBeNull()
    expect(vault.saved.youtube?.via).toBe('desktop')
    expect(fake.closed()).toBe(true)
  })

  test('ignores an answer with the wrong state', async () => {
    const calls: Call[] = []
    const fake = session()
    const { service } = build(calls, () => Promise.resolve(fake.session))
    await service.load()
    await service.link('youtube')
    fake.deliver('?code=4%2F0AbCdEf&state=forged')
    await settle()
    const status = service.status().find((entry) => entry.provider === 'youtube')
    expect(status?.linked).toBe(false)
    expect(status?.error).toContain('not valid')
    expect(calls.some((call) => call.url.endsWith('/desktop/token'))).toBe(false)
  })

  test('reports a declined sign-in', async () => {
    const fake = session()
    const { service, opened } = build([], () => Promise.resolve(fake.session))
    await service.load()
    await service.link('youtube')
    const state = new URL(opened[0] ?? '').searchParams.get('state') ?? ''
    fake.deliver(`?error=access_denied&state=${state}`)
    await settle()
    expect(service.status().find((entry) => entry.provider === 'youtube')?.error).toBe(
      'The sign-in was declined'
    )
  })

  test('cancelling stops the listener', async () => {
    const fake = session()
    const { service } = build([], () => Promise.resolve(fake.session))
    await service.load()
    await service.link('youtube')
    service.cancel('youtube')
    expect(fake.closed()).toBe(true)
    expect(service.status().find((entry) => entry.provider === 'youtube')?.pending).toBeNull()
  })

  test('renews a browser sign-in through the desktop gateway endpoint', async () => {
    const calls: Call[] = []
    const vault = new MemoryVault({
      youtube: {
        accessToken: 'old',
        refreshToken: 'refresh-token-123',
        expiresAt: 0,
        userId: 'UC1',
        displayName: 'My Channel',
        via: 'desktop'
      }
    })
    const { service } = build(calls, () => Promise.reject(new Error('unused')), vault)
    await service.load()
    await service.liveStatus('youtube').catch(() => undefined)
    expect(calls[0]?.url).toBe(`${DefaultEndpoints.tokenGateway}/desktop/refresh`)
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ refreshToken: 'refresh-token-123' })
  })

  test('a failed exchange shows an error and links nothing', async () => {
    const fake = session()
    const { service, opened } = build(
      [],
      () => Promise.resolve(fake.session),
      new MemoryVault(),
      400
    )
    await service.load()
    await service.link('youtube')
    const state = new URL(opened[0] ?? '').searchParams.get('state') ?? ''
    fake.deliver(`?code=4%2F0AbCdEf&state=${state}`)
    await settle()
    const status = service.status().find((entry) => entry.provider === 'youtube')
    expect(status?.linked).toBe(false)
    expect(status?.error).toContain('Google sign-in failed')
  })
})

describe('desktop client id configuration', () => {
  test('reads the desktop client id and keeps the device client optional', () => {
    const both = parseOAuthConfig(configText)
    expect(both.youtube).toEqual({ clientId: 'device', desktopClientId: 'desktop' })
    const onlyDesktop = parseOAuthConfig(JSON.stringify({ youtube: { desktopClientId: 'd' } }))
    expect(onlyDesktop.youtube).toEqual({ clientId: '', desktopClientId: 'd' })
    expect(parseOAuthConfig(JSON.stringify({ youtube: { clientId: '' } })).youtube).toBeNull()
  })
})

describe('loopback listener', () => {
  const texts = { title: 'StreamStudio', done: 'Signed in', failed: 'Did not finish' }

  test('passes the answer on and shows the done page', async () => {
    const listener = await startLoopbackRedirect(texts, 5000)
    const response = await fetch(`${listener.redirectUri}/?code=abc&state=xyz`)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Signed in')
    expect(await listener.result).toBe(`${listener.redirectUri}/?code=abc&state=xyz`)
    listener.close()
  })

  test('shows the failure page for a declined answer', async () => {
    const listener = await startLoopbackRedirect(texts, 5000)
    const response = await fetch(`${listener.redirectUri}/?error=access_denied`)
    expect(await response.text()).toContain('Did not finish')
    expect(await listener.result).toContain('error=access_denied')
    listener.close()
  })

  test('ignores requests that carry no answer and requests for other paths', async () => {
    const listener = await startLoopbackRedirect(texts, 300)
    expect((await fetch(`${listener.redirectUri}/favicon.ico`)).status).toBe(404)
    expect((await fetch(`${listener.redirectUri}/`)).status).toBe(404)
    expect((await fetch(`${listener.redirectUri}/other?code=abc`)).status).toBe(404)
    expect(await listener.result).toBeNull()
  })

  test('only accepts the first answer', async () => {
    const listener = await startLoopbackRedirect(texts, 5000)
    await fetch(`${listener.redirectUri}/?code=first&state=a`)
    const second = await fetch(`${listener.redirectUri}/?code=second&state=a`).catch(() => null)
    expect(second === null || second.status === 404).toBe(true)
    expect(await listener.result).toContain('code=first')
    listener.close()
  })

  test('a timeout ends the wait without an answer', async () => {
    const listener = await startLoopbackRedirect(texts, 50)
    expect(await listener.result).toBeNull()
  })
})
