import { describe, expect, test } from 'bun:test'
import type { GatewayReply } from '../Source/YoutubeGateway'
import { handleTwitchRequest, TwitchRefreshPath, TwitchTokenPath } from '../Source/TwitchGateway'

interface Sent {
  url: string
  body: URLSearchParams
}

function run(
  path: string,
  body: unknown,
  answer: Response,
  sent: Sent[] = []
): Promise<GatewayReply> {
  return handleTwitchRequest(
    {
      config: { clientId: 'client-id', clientSecret: 'very-secret' },
      fetcher: (url, init) => {
        sent.push({
          url,
          body: new URLSearchParams(typeof init.body === 'string' ? init.body : '')
        })
        return Promise.resolve(answer)
      }
    },
    'POST',
    path,
    'application/json',
    JSON.stringify(body)
  )
}

describe('Twitch gateway', () => {
  test('exchanges a code with the secret and a fixed redirect address', async () => {
    const sent: Sent[] = []
    const result = await run(
      TwitchTokenPath,
      { code: 'abcdefghij1234567890' },
      new Response(
        JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 14000, scope: ['x'] })
      ),
      sent
    )
    expect(result.status).toBe(200)
    expect(JSON.parse(result.body)).toEqual({
      access_token: 'a',
      refresh_token: 'r',
      expires_in: 14000
    })
    expect(sent[0]?.url).toBe('https://id.twitch.tv/oauth2/token')
    expect(sent[0]?.body.get('client_secret')).toBe('very-secret')
    expect(sent[0]?.body.get('redirect_uri')).toBe('http://localhost')
    expect(sent[0]?.body.get('grant_type')).toBe('authorization_code')
  })

  test('refreshes a token and passes a rejection through', async () => {
    const sent: Sent[] = []
    const result = await run(
      TwitchRefreshPath,
      { refreshToken: 'old-refresh-token' },
      new Response(JSON.stringify({ status: 400, message: 'Invalid refresh token' }), {
        status: 400
      }),
      sent
    )
    expect(result.status).toBe(400)
    expect((JSON.parse(result.body) as { message: string }).message).toBe('Invalid refresh token')
    expect(sent[0]?.body.get('grant_type')).toBe('refresh_token')
  })

  test('rejects a malformed code and extra fields without calling Twitch', async () => {
    const sent: Sent[] = []
    expect((await run(TwitchTokenPath, { code: 'x y' }, new Response('{}'), sent)).status).toBe(400)
    const extra = await run(
      TwitchTokenPath,
      { code: 'abcdefghij1234567890', redirectUri: 'https://evil.test' },
      new Response('{}'),
      sent
    )
    expect(extra.status).toBe(400)
    expect(sent).toHaveLength(0)
  })
})
