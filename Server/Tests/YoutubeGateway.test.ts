import { describe, expect, test } from 'bun:test'
import { handleGatewayRequest, RefreshPath, TokenPath } from '../Source/YoutubeGateway'
import type { GatewayDependencies } from '../Source/YoutubeGateway'

interface Sent {
  url: string
  body: URLSearchParams
}

function dependencies(
  answer: () => Response | Promise<Response>,
  sent: Sent[] = []
): GatewayDependencies {
  return {
    config: { clientId: 'client-id', clientSecret: 'very-secret' },
    fetcher: (url, init) => {
      sent.push({ url, body: new URLSearchParams(typeof init.body === 'string' ? init.body : '') })
      return Promise.resolve(answer())
    }
  }
}

function google(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

const json = 'application/json'
const deviceBody = JSON.stringify({ deviceCode: 'AH-1Ng2abcdefghij' })
const refreshBody = JSON.stringify({ refreshToken: '1//0gAbCdEf_gh-ij' })

describe('YouTube gateway', () => {
  test('adds the secret to a device code exchange and returns the tokens', async () => {
    const sent: Sent[] = []
    const result = await handleGatewayRequest(
      dependencies(() => google({ access_token: 'a', refresh_token: 'r', expires_in: 3599 }), sent),
      'POST',
      TokenPath,
      json,
      deviceBody
    )
    expect(result.status).toBe(200)
    expect(JSON.parse(result.body)).toEqual({
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 3599
    })
    expect(sent[0]?.url).toBe('https://oauth2.googleapis.com/token')
    expect(sent[0]?.body.get('client_secret')).toBe('very-secret')
    expect(sent[0]?.body.get('client_id')).toBe('client-id')
    expect(sent[0]?.body.get('device_code')).toBe('AH-1Ng2abcdefghij')
    expect(sent[0]?.body.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:device_code')
    expect(result.body).not.toContain('very-secret')
  })

  test('refreshes a token with the secret', async () => {
    const sent: Sent[] = []
    const result = await handleGatewayRequest(
      dependencies(() => google({ access_token: 'b', expires_in: 3000 }), sent),
      'POST',
      RefreshPath,
      json,
      refreshBody
    )
    expect(result.status).toBe(200)
    expect(sent[0]?.body.get('grant_type')).toBe('refresh_token')
    expect(sent[0]?.body.get('refresh_token')).toBe('1//0gAbCdEf_gh-ij')
    expect(sent[0]?.body.get('client_secret')).toBe('very-secret')
  })

  test('only forwards known fields from the answer', async () => {
    const result = await handleGatewayRequest(
      dependencies(() => google({ access_token: 'a', id_token: 'leak', client_secret: 'leak' })),
      'POST',
      TokenPath,
      json,
      deviceBody
    )
    expect(JSON.parse(result.body)).toEqual({ access_token: 'a' })
  })

  test('passes the normal sign-in waiting answers through', async () => {
    for (const status of [400, 403, 428]) {
      const result = await handleGatewayRequest(
        dependencies(() => google({ error: 'authorization_pending' }, status)),
        'POST',
        TokenPath,
        json,
        deviceBody
      )
      expect(result.status).toBe(status)
      expect(JSON.parse(result.body)).toEqual({ error: 'authorization_pending' })
    }
  })

  test('hides upstream failures behind a bad gateway answer', async () => {
    const statusFailure = await handleGatewayRequest(
      dependencies(() => google({ error: 'internal' }, 500)),
      'POST',
      TokenPath,
      json,
      deviceBody
    )
    expect(statusFailure.status).toBe(502)
    const notJson = await handleGatewayRequest(
      dependencies(() => new Response('<html>oops</html>', { status: 200 })),
      'POST',
      TokenPath,
      json,
      deviceBody
    )
    expect(notJson.status).toBe(502)
    const offline = await handleGatewayRequest(
      { ...dependencies(() => google({})), fetcher: () => Promise.reject(new Error('offline')) },
      'POST',
      TokenPath,
      json,
      deviceBody
    )
    expect(offline.status).toBe(502)
    expect(offline.body).not.toContain('offline')
  })

  test('rejects anything that is not a plain, small, valid request', async () => {
    const call = (
      method: string,
      path: string,
      type: string,
      body: string
    ): Promise<{ status: number }> =>
      handleGatewayRequest(
        dependencies(() => google({})),
        method,
        path,
        type,
        body
      )
    expect((await call('GET', TokenPath, json, '')).status).toBe(405)
    expect((await call('POST', '/api/youtube/other', json, deviceBody)).status).toBe(404)
    expect((await call('POST', TokenPath, 'text/plain', deviceBody)).status).toBe(415)
    expect((await call('POST', TokenPath, json, 'not json')).status).toBe(400)
    expect((await call('POST', TokenPath, json, '[]')).status).toBe(400)
    expect((await call('POST', TokenPath, json, '{"deviceCode":"short"}')).status).toBe(400)
    expect((await call('POST', TokenPath, json, '{"deviceCode":"has spaces in it!"}')).status).toBe(
      400
    )
    expect(
      (await call('POST', TokenPath, json, '{"deviceCode":"AH-1Ng2abcdefghij","scope":"x"}')).status
    ).toBe(400)
    expect((await call('POST', RefreshPath, json, deviceBody)).status).toBe(400)
    expect(
      (await call('POST', TokenPath, json, JSON.stringify({ deviceCode: 'a'.repeat(5000) }))).status
    ).toBe(413)
  })
})
