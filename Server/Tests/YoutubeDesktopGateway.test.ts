import { describe, expect, test } from 'bun:test'
import {
  DesktopRefreshPath,
  DesktopTokenPath,
  handleGatewayRequest
} from '../Source/YoutubeGateway'
import type { GatewayDependencies } from '../Source/YoutubeGateway'

interface Sent {
  url: string
  body: URLSearchParams
}

function dependencies(sent: Sent[] = [], withDesktop = true, status = 200): GatewayDependencies {
  return {
    config: { clientId: 'device-client', clientSecret: 'device-secret' },
    ...(withDesktop
      ? { desktop: { clientId: 'desktop-client', clientSecret: 'desktop-secret' } }
      : {}),
    fetcher: (url, init) => {
      sent.push({ url, body: new URLSearchParams(typeof init.body === 'string' ? init.body : '') })
      return Promise.resolve(
        new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 3599 }), {
          status
        })
      )
    }
  }
}

const json = 'application/json'
const verifier = 'A'.repeat(43)
const exchangeBody = JSON.stringify({
  code: '4/0AbCdEfGh-ij_kl',
  codeVerifier: verifier,
  redirectUri: 'http://127.0.0.1:53211'
})

describe('YouTube desktop sign-in gateway', () => {
  test('exchanges a code with the desktop client, the verifier and the loopback address', async () => {
    const sent: Sent[] = []
    const result = await handleGatewayRequest(
      dependencies(sent),
      'POST',
      DesktopTokenPath,
      json,
      exchangeBody
    )
    expect(result.status).toBe(200)
    expect(JSON.parse(result.body)).toEqual({
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 3599
    })
    expect(sent[0]?.url).toBe('https://oauth2.googleapis.com/token')
    expect(sent[0]?.body.get('client_id')).toBe('desktop-client')
    expect(sent[0]?.body.get('client_secret')).toBe('desktop-secret')
    expect(sent[0]?.body.get('grant_type')).toBe('authorization_code')
    expect(sent[0]?.body.get('code_verifier')).toBe(verifier)
    expect(sent[0]?.body.get('redirect_uri')).toBe('http://127.0.0.1:53211')
  })

  test('refreshes a token with the desktop client', async () => {
    const sent: Sent[] = []
    const result = await handleGatewayRequest(
      dependencies(sent),
      'POST',
      DesktopRefreshPath,
      json,
      JSON.stringify({ refreshToken: '1//0gAbCdEf_gh-ij' })
    )
    expect(result.status).toBe(200)
    expect(sent[0]?.body.get('client_id')).toBe('desktop-client')
    expect(sent[0]?.body.get('grant_type')).toBe('refresh_token')
  })

  test('is not found when no desktop client is configured', async () => {
    const result = await handleGatewayRequest(
      dependencies([], false),
      'POST',
      DesktopTokenPath,
      json,
      exchangeBody
    )
    expect(result.status).toBe(404)
  })

  test('refuses a redirect address that is not on the loopback interface', async () => {
    for (const redirectUri of [
      'https://evil.example.test',
      'http://127.0.0.1.evil.test:80',
      'http://localhost:53211',
      'http://127.0.0.1:53211/path'
    ]) {
      const sent: Sent[] = []
      const result = await handleGatewayRequest(
        dependencies(sent),
        'POST',
        DesktopTokenPath,
        json,
        JSON.stringify({ code: '4/0AbCdEfGh-ij_kl', codeVerifier: verifier, redirectUri })
      )
      expect(result.status).toBe(400)
      expect(sent).toHaveLength(0)
    }
  })

  test('refuses a short verifier, extra fields and missing fields', async () => {
    const bodies = [
      { code: '4/0AbCdEfGh-ij_kl', codeVerifier: 'short', redirectUri: 'http://127.0.0.1:5000' },
      {
        code: '4/0AbCdEfGh-ij_kl',
        codeVerifier: verifier,
        redirectUri: 'http://127.0.0.1:5000',
        extra: 'x'
      },
      { code: '4/0AbCdEfGh-ij_kl', codeVerifier: verifier }
    ]
    for (const body of bodies) {
      const result = await handleGatewayRequest(
        dependencies(),
        'POST',
        DesktopTokenPath,
        json,
        JSON.stringify(body)
      )
      expect(result.status).toBe(400)
    }
  })

  test('keeps the same rules for method and content type', async () => {
    expect(
      (await handleGatewayRequest(dependencies(), 'GET', DesktopTokenPath, json, exchangeBody))
        .status
    ).toBe(405)
    expect(
      (
        await handleGatewayRequest(
          dependencies(),
          'POST',
          DesktopTokenPath,
          'text/plain',
          exchangeBody
        )
      ).status
    ).toBe(415)
  })
})
