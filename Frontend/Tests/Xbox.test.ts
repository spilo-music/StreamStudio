import { afterEach, describe, expect, test } from 'bun:test'
import { request } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describeError } from '../Source/Main/Xbox/DescribeError'
import { PlayerServer } from '../Source/Main/Xbox/PlayerServer'
import type { PlayerBackend } from '../Source/Main/Xbox/PlayerServer'
import { fitRect, parseEnhance, sharpnessFor } from '../Source/XboxPlayer/Enhance'
import {
  XboxApi,
  XboxApiError,
  deviceInfo,
  sdpBody,
  sessionBody
} from '../Source/Main/Xbox/XboxApi'
import { XboxService } from '../Source/Main/Xbox/XboxService'
import type { XboxAuthPort } from '../Source/Main/Xbox/XboxService'
import {
  clientMetadataPacket,
  expandRemoteCandidates,
  hasH264,
  metadataPacket,
  orderCodecs,
  parseRemoteCandidates,
  stereoSdp,
  teredoEndpoint
} from '../Source/XboxPlayer/PlayerProtocol'

const web = { uhs: 'uhs1', token: 'tok1' }
const host = { host: 'weu.gssv-play-prod.xboxlive.com', gsToken: 'gs1' }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

interface Call {
  url: string
  method: string
  headers: Headers
  body: string
}

function recordingFetch(handler: (call: Call) => Response): {
  fetcher: (u: string, i?: RequestInit) => Promise<Response>
  calls: Call[]
} {
  const calls: Call[] = []
  return {
    calls,
    fetcher: (url, init) => {
      const call: Call = {
        url,
        method: init?.method ?? 'GET',
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? init.body : ''
      }
      calls.push(call)
      return Promise.resolve(handler(call))
    }
  }
}

describe('XboxApi', () => {
  test('lists consoles with the Xbox Live authorization header', async () => {
    const { fetcher, calls } = recordingFetch(() =>
      json({
        result: [
          { id: 'F400', name: 'Living room', consoleType: 'XboxSeriesX', powerState: 'On' },
          { name: 'no id' }
        ]
      })
    )
    const consoles = await new XboxApi(fetcher).consoles(web)
    expect(consoles).toEqual([
      { id: 'F400', name: 'Living room', consoleType: 'XboxSeriesX', powerState: 'On' }
    ])
    expect(calls[0]?.headers.get('Authorization')).toBe('XBL3.0 x=uhs1;tok1')
    expect(calls[0]?.headers.get('x-xbl-contract-version')).toBe('4')
  })

  test('reads the gamertag', async () => {
    const { fetcher } = recordingFetch(() =>
      json({ profileUsers: [{ settings: [{ id: 'Gamertag', value: 'Player One' }] }] })
    )
    expect(await new XboxApi(fetcher).gamertag(web)).toBe('Player One')
  })

  test('starts a home session for the chosen console', async () => {
    const { fetcher, calls } = recordingFetch(() => json({ sessionPath: 'v5/sessions/home/abc' }))
    const start = await new XboxApi(fetcher).startSession(host, 'F400', 1080)
    expect(start.sessionPath).toBe('v5/sessions/home/abc')
    expect(calls[0]?.url).toBe('https://weu.gssv-play-prod.xboxlive.com/v5/sessions/home/play')
    expect(calls[0]?.headers.get('Authorization')).toBe('Bearer gs1')
    expect(calls[0]?.headers.get('X-Gssv-Client')).toBe('XboxComBrowser')
    expect((JSON.parse(calls[0]?.body ?? '{}') as { serverId: string }).serverId).toBe('F400')
  })

  test('maps the quality to a device profile', () => {
    expect(deviceInfo(1080)).toContain('"name":"windows"')
    expect(deviceInfo(720)).toContain('"name":"android"')
    expect(sessionBody('X1')).toContain('"serverId":"X1"')
    expect(sdpBody('v=0')).toContain('"messageType":"offer"')
  })

  test('waits for the console to answer the SDP offer', async () => {
    let polls = 0
    const { fetcher } = recordingFetch((call) => {
      if (call.method === 'POST') {
        return json({})
      }
      polls += 1
      return polls < 3
        ? new Response(null, { status: 204 })
        : json({ exchangeResponse: JSON.stringify({ sdp: 'answer-sdp' }) })
    })
    const answer = await new XboxApi(fetcher).exchangeSdp(
      host,
      1080,
      'v5/sessions/home/abc',
      'offer',
      10,
      1
    )
    expect(answer).toBe('answer-sdp')
    expect(polls).toBe(3)
  })

  test('returns the remote ICE candidates', async () => {
    const { fetcher } = recordingFetch((call) =>
      call.method === 'POST'
        ? json({})
        : json({ exchangeResponse: JSON.stringify([{ candidate: 'a=candidate:1' }]) })
    )
    const candidates = await new XboxApi(fetcher).exchangeIce(
      host,
      1080,
      'v5/sessions/home/abc',
      ['x'],
      5,
      1
    )
    expect(candidates).toEqual([{ candidate: 'a=candidate:1' }])
  })

  test('turns HTTP failures into errors with the status', async () => {
    const { fetcher } = recordingFetch(() => json({}, 403))
    const failure = await new XboxApi(fetcher).startSession(host, 'F400', 1080).then(
      () => null,
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(XboxApiError)
    expect((failure as XboxApiError).status).toBe(403)
  })
})

interface FakeApi {
  states: string[]
  calls: string[]
  api: XboxApi
}

function fakeApi(states: string[]): FakeApi {
  const calls: string[] = []
  let index = 0
  const { fetcher } = recordingFetch((call) => {
    calls.push(`${call.method} ${call.url.replace('https://weu.gssv-play-prod.xboxlive.com', '')}`)
    if (call.url.endsWith('/play')) {
      return json({ sessionPath: 'v5/sessions/home/s1' })
    }
    if (call.url.endsWith('/state')) {
      const state = states[Math.min(index, states.length - 1)] ?? ''
      index += 1
      return json({ state })
    }
    return json({})
  })
  return { states, calls, api: new XboxApi(fetcher) }
}

function fakeAuth(): XboxAuthPort {
  return {
    isLinked: () => true,
    startLink: () => Promise.reject(new Error('unused')),
    cancelLink: () => undefined,
    unlink: () => undefined,
    webToken: () => Promise.resolve(web),
    streamHost: () => Promise.resolve(host),
    connectToken: () => Promise.resolve('connect-token')
  }
}

function serviceWith(
  states: string[],
  extra: { provisionTimeoutMs?: number } = {}
): { service: XboxService; calls: string[] } {
  const { api, calls } = fakeApi(states)
  const service = new XboxService({
    api,
    auth: fakeAuth(),
    playerUrl: () => 'http://127.0.0.1:1/xbox/player',
    onChange: () => undefined,
    sleep: () => Promise.resolve(),
    keepaliveMs: 5,
    pollMs: 0,
    ...extra
  })
  return { service, calls }
}

describe('XboxService', () => {
  test('connects the user once when the session is ready and waits for provisioning', async () => {
    const { service, calls } = serviceWith([
      'Provisioning',
      'ReadyToConnect',
      'ReadyToConnect',
      'Provisioned'
    ])
    await service.openSession('F400', 1080)
    expect(service.hasSession()).toBe(true)
    expect(calls.filter((entry) => entry.includes('/connect'))).toHaveLength(1)
    await service.closeSession()
    expect(calls.some((entry) => entry.startsWith('DELETE'))).toBe(true)
    expect(service.hasSession()).toBe(false)
  })

  test('fails and cleans up when the console reports a failure', async () => {
    const { service, calls } = serviceWith(['Provisioning', 'Failed'])
    const failure = await service.openSession('F400', 1080).then(
      () => null,
      (error: unknown) => error
    )
    expect(String(failure)).toContain('could not start')
    expect(calls.some((entry) => entry.startsWith('DELETE'))).toBe(true)
    expect(service.hasSession()).toBe(false)
  })

  test('cleans up the session when a poll fails unexpectedly', async () => {
    const calls: string[] = []
    let stateCalls = 0
    const { fetcher } = recordingFetch((call) => {
      calls.push(
        `${call.method} ${call.url.replace('https://weu.gssv-play-prod.xboxlive.com', '')}`
      )
      if (call.url.endsWith('/play')) {
        return json({ sessionPath: 'v5/sessions/home/s1' })
      }
      if (call.url.endsWith('/state')) {
        stateCalls += 1
        return stateCalls === 1 ? json({ state: 'Provisioning' }) : json({}, 500)
      }
      return json({})
    })
    const service = new XboxService({
      api: new XboxApi(fetcher),
      auth: fakeAuth(),
      playerUrl: () => 'http://127.0.0.1:1/xbox/player',
      onChange: () => undefined,
      sleep: () => Promise.resolve(),
      keepaliveMs: 5,
      pollMs: 0
    })
    const failure = await service.openSession('F400', 1080).then(
      () => null,
      (error: unknown) => error
    )
    expect(failure).not.toBeNull()
    expect(calls.some((entry) => entry.startsWith('DELETE'))).toBe(true)
    expect(service.hasSession()).toBe(false)
  })

  test('gives up when the console never becomes ready', async () => {
    const { service } = serviceWith(['Provisioning'], { provisionTimeoutMs: 0 })
    const failure = await service.openSession('F400', 1080).then(
      () => null,
      (error: unknown) => error
    )
    expect(String(failure)).toContain('too long')
  })

  test('sends keepalives while a session is open', async () => {
    const { service, calls } = serviceWith(['Provisioned'])
    await service.openSession('F400', 720)
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 40))
    await service.closeSession()
    expect(calls.filter((entry) => entry.includes('/keepalive')).length).toBeGreaterThan(0)
  })

  test('exchange calls need an open session', async () => {
    const { service } = serviceWith(['Provisioned'])
    const failure = await service.exchangeSdp('offer').then(
      () => null,
      (error: unknown) => error
    )
    expect(String(failure)).toContain('no active')
  })

  test('reports the account status', () => {
    const { service } = serviceWith(['Provisioned'])
    const status = service.status()
    expect(status.linked).toBe(true)
    expect(status.playerUrl).toContain('/xbox/player')
  })
})

let directory = ''
let server: PlayerServer | null = null

afterEach(async () => {
  await server?.stop()
  server = null
  if (directory !== '') {
    rmSync(directory, { recursive: true, force: true })
    directory = ''
  }
})

function backend(): { backend: PlayerBackend; log: string[] } {
  const log: string[] = []
  return {
    log,
    backend: {
      openSession: (consoleId, quality) => {
        log.push(`open ${consoleId} ${String(quality)}`)
        return Promise.resolve()
      },
      exchangeSdp: (offer) => {
        log.push(`sdp ${offer}`)
        return Promise.resolve('answer')
      },
      exchangeIce: (candidates) => {
        log.push(`ice ${String(candidates.length)}`)
        return Promise.resolve([{ candidate: 'c' }])
      },
      closeSession: () => {
        log.push('close')
        return Promise.resolve()
      }
    }
  }
}

async function startServer(): Promise<{ port: number; log: string[] }> {
  directory = mkdtempSync(join(tmpdir(), 'ss-xbox-'))
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'Index.html'), '<html>player</html>')
  writeFileSync(join(directory, 'Player.js'), 'console.log(1)')
  writeFileSync(join(directory, 'Player.css'), 'body{}')
  const fake = backend()
  server = new PlayerServer(fake.backend, directory)
  const port = await server.start(0)
  return { port, log: fake.log }
}

function send(
  port: number,
  method: string,
  path: string,
  options: { body?: string; type?: string; host?: string } = {}
): Promise<{
  status: number
  text: string
  headers: Record<string, string | string[] | undefined>
}> {
  return new Promise((resolvePromise, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          Host: options.host ?? `127.0.0.1:${String(port)}`,
          ...(options.body === undefined
            ? {}
            : { 'Content-Type': options.type ?? 'application/json' })
        }
      },
      (response) => {
        let text = ''
        response.on('data', (chunk: Buffer) => {
          text += chunk.toString()
        })
        response.on('end', () => {
          resolvePromise({ status: response.statusCode ?? 0, text, headers: response.headers })
        })
      }
    )
    req.on('error', reject)
    if (options.body !== undefined) {
      req.write(options.body)
    }
    req.end()
  })
}

describe('PlayerServer', () => {
  test('serves the player files with a strict content policy', async () => {
    const { port } = await startServer()
    const page = await send(port, 'GET', '/xbox/player?console=F400&quality=1080')
    expect(page.status).toBe(200)
    expect(page.text).toContain('player')
    expect(String(page.headers['content-security-policy'])).toContain("default-src 'self'")
    expect((await send(port, 'GET', '/xbox/player.js')).status).toBe(200)
    expect((await send(port, 'GET', '/other')).status).toBe(404)
  })

  test('rejects requests that do not address the loopback host', async () => {
    const { port } = await startServer()
    const result = await send(port, 'GET', '/xbox/player', { host: 'evil.example' })
    expect(result.status).toBe(403)
  })

  test('runs the session, offer and candidate exchange through the backend', async () => {
    const { port, log } = await startServer()
    const open = await send(port, 'POST', '/xbox/api/session', {
      body: JSON.stringify({ consoleId: 'F400', quality: 1080 })
    })
    expect(open.status).toBe(200)
    const sdp = await send(port, 'POST', '/xbox/api/sdp', {
      body: JSON.stringify({ sdp: 'offer' })
    })
    expect(JSON.parse(sdp.text)).toEqual({ sdp: 'answer' })
    const ice = await send(port, 'POST', '/xbox/api/ice', {
      body: JSON.stringify({ candidates: ['a', 'b'] })
    })
    expect(JSON.parse(ice.text)).toEqual({ candidates: [{ candidate: 'c' }] })
    await send(port, 'POST', '/xbox/api/stop', { body: '{}' })
    expect(log).toEqual(['open F400 1080', 'sdp offer', 'ice 2', 'close'])
  })

  test('validates input and content type', async () => {
    const { port, log } = await startServer()
    expect(
      (
        await send(port, 'POST', '/xbox/api/session', {
          body: JSON.stringify({ consoleId: '../x', quality: 1080 })
        })
      ).status
    ).toBe(400)
    expect(
      (
        await send(port, 'POST', '/xbox/api/session', {
          body: JSON.stringify({ consoleId: 'F400', quality: 4 })
        })
      ).status
    ).toBe(400)
    expect(
      (await send(port, 'POST', '/xbox/api/ice', { body: JSON.stringify({ candidates: [1] }) }))
        .status
    ).toBe(400)
    expect(
      (await send(port, 'POST', '/xbox/api/session', { body: 'x', type: 'text/plain' })).status
    ).toBe(415)
    expect((await send(port, 'POST', '/xbox/api/session', { body: '{bad' })).status).toBe(400)
    expect(log).toHaveLength(0)
  })
})

describe('player protocol', () => {
  const capabilities = [
    { mimeType: 'video/VP8' },
    { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=42e01f' },
    { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=4d001f' },
    { mimeType: 'video/H264', sdpFmtpLine: 'profile-level-id=420029' },
    { mimeType: 'video/rtx' }
  ]

  test('prefers high profile H.264 and drops unrelated codecs', () => {
    const ordered = orderCodecs(capabilities).map((codec) => codec.sdpFmtpLine ?? codec.mimeType)
    expect(ordered).toEqual([
      'profile-level-id=4d001f',
      'profile-level-id=42e01f',
      'profile-level-id=420029',
      'video/VP8'
    ])
    expect(hasH264(capabilities)).toBe(true)
    expect(hasH264([{ mimeType: 'video/VP8' }])).toBe(false)
  })

  test('turns on stereo audio in the offer', () => {
    expect(stereoSdp('a=fmtp:111 useinbandfec=1')).toContain('useinbandfec=1; stereo=1')
  })

  test('builds the client metadata and frame packets', () => {
    const hello = new DataView(clientMetadataPacket(5))
    expect(hello.byteLength).toBe(15)
    expect(hello.getUint16(0, true)).toBe(8)
    expect(hello.getUint8(14)).toBe(1)
    const frames = new DataView(
      metadataPacket(
        3,
        [{ serverDataKey: 7, arrivalMs: 1, submittedMs: 2, decodedMs: 3, renderedMs: 4 }],
        10
      )
    )
    expect(frames.byteLength).toBe(14 + 1 + 28)
    expect(frames.getUint16(0, true)).toBe(1)
    expect(frames.getUint32(2, true)).toBe(3)
    expect(frames.getUint8(14)).toBe(1)
    expect(frames.getUint32(15, true)).toBe(7)
    expect(frames.getUint32(15 + 16, true)).toBe(4)
  })

  test('parses remote candidates and expands Teredo addresses', () => {
    const parsed = parseRemoteCandidates([
      { candidate: 'a=candidate:1 1 UDP 1 10.0.0.1 9002 typ host', sdpMid: '0', sdpMLineIndex: 0 },
      { candidate: 'a=end-of-candidates' },
      'junk',
      {}
    ])
    expect(parsed).toHaveLength(2)
    expect(expandRemoteCandidates(parsed)).toHaveLength(1)
    const teredo = '2001:0:4137:9e76:0:fffe:f5ff:feb1'
    expect(teredoEndpoint(teredo)).not.toBeNull()
    const expanded = expandRemoteCandidates([
      { candidate: `a=candidate:2 1 UDP 1 ${teredo} 9002 typ host`, sdpMid: '0', sdpMLineIndex: 0 }
    ])
    expect(expanded).toHaveLength(3)
    expect(expanded[0]?.candidate).toContain('typ host')
  })
})

describe('describeError', () => {
  test('turns any rejection into readable text', () => {
    expect(describeError(new Error('boom'))).toBe('boom')
    expect(describeError('No refresh token')).toBe('No refresh token')
    expect(describeError({ message: 'from object' })).toBe('from object')
    expect(describeError({}, 'fallback')).toBe('fallback')
    expect(describeError(undefined)).toBe('The request failed')
  })
})

describe('XboxService without an account', () => {
  test('asks the user to sign in before opening a session', async () => {
    const { api } = fakeApi(['Provisioned'])
    const service = new XboxService({
      api,
      auth: { ...fakeAuth(), isLinked: () => false },
      playerUrl: () => '',
      onChange: () => undefined
    })
    const failure = await service.openSession('F400', 1080).then(
      () => null,
      (error: unknown) => error
    )
    expect(String(failure)).toContain('Sign in')
  })
})

describe('console discovery', () => {
  function discoveryService(handler: (url: string) => Response): XboxService {
    const { fetcher } = recordingFetch((call) => handler(call.url))
    return new XboxService({
      api: new XboxApi(fetcher),
      auth: fakeAuth(),
      playerUrl: () => '',
      onChange: () => undefined
    })
  }

  test('merges the streaming list with the Xbox Live list', async () => {
    const service = discoveryService((url) => {
      if (url.includes('xccs.xboxlive.com')) {
        return json({
          result: [{ id: 'A1', name: 'Living room', consoleType: 'XboxSeriesX', powerState: 'On' }]
        })
      }
      if (url.includes('/v6/servers/home')) {
        return json({
          results: [
            {
              serverId: 'A1',
              deviceName: 'Living room',
              powerState: 'ConnectedStandby',
              consoleType: 'XboxSeriesX'
            },
            { serverId: 'B2', deviceName: 'Bedroom', powerState: 'On', consoleType: 'XboxOne' }
          ]
        })
      }
      return json({ profileUsers: [{ settings: [{ id: 'Gamertag', value: 'Tester' }] }] })
    })
    await service.refresh()
    const status = service.status()
    expect(status.consoles.map((entry) => entry.id).sort()).toEqual(['A1', 'B2'])
    expect(status.consoles.find((entry) => entry.id === 'A1')?.powerState).toBe('ConnectedStandby')
    expect(status.gamertag).toBe('Tester')
    expect(status.diagnostics.some((line) => line.includes('2 consoles'))).toBe(true)
  })

  test('explains an empty result and a failing list', async () => {
    const service = discoveryService((url) => {
      if (url.includes('xccs.xboxlive.com')) {
        return json({ result: [] })
      }
      if (url.includes('/v6/servers/home')) {
        return json({}, 403)
      }
      return json({})
    })
    await service.refresh()
    const status = service.status()
    expect(status.consoles).toHaveLength(0)
    expect(status.diagnostics.join(' ')).toContain('0 consoles')
    expect(status.diagnostics.join(' ')).toContain('failed')
    expect(status.error).toBe('')
  })

  test('shows an error when both lists fail', async () => {
    const service = discoveryService(() => json({}, 401))
    await service.refresh()
    expect(service.status().error).not.toBe('')
  })
})

describe('video enhancement settings', () => {
  test('defaults to light and accepts only known levels', () => {
    expect(parseEnhance(null)).toBe('light')
    expect(parseEnhance('strong')).toBe('strong')
    expect(parseEnhance('off')).toBe('off')
    expect(parseEnhance('weird')).toBe('light')
    expect(sharpnessFor('off')).toBe(0)
    expect(sharpnessFor('strong')).toBeGreaterThan(sharpnessFor('light'))
  })

  test('fits the picture inside the canvas without stretching', () => {
    expect(fitRect(1920, 1080, 1920, 1080)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(fitRect(1280, 720, 1920, 1200)).toEqual({ x: 0, y: 60, width: 1920, height: 1080 })
    expect(fitRect(0, 0, 640, 360)).toEqual({ x: 0, y: 0, width: 640, height: 360 })
  })
})

describe('XboxAuth generation race', () => {
  test('a stale sign-in does not wipe a different, already-linked account', async () => {
    const { XboxAuth } = await import('../Source/Main/Xbox/XboxAuth')
    const { default: UserTokenCtor } = await import('xal-node/dist/lib/tokens/usertoken.js')
    type UserTokenData = ConstructorParameters<typeof UserTokenCtor>[0]
    const validToken: UserTokenData = {
      token_type: 'bearer',
      expires_in: 3600,
      scope: 's',
      access_token: 'VALID',
      refresh_token: 'VALIDR'
    }
    const staleToken: UserTokenData = {
      token_type: 'bearer',
      expires_in: 3600,
      scope: 's',
      access_token: 'STALE',
      refresh_token: 'STALER'
    }
    let saved: UserTokenData | undefined
    const vault = {
      load: () => Promise.resolve(undefined),
      save: (token: UserTokenData | undefined) => {
        saved = token
        return Promise.resolve()
      }
    }
    let resolvePoll: (() => void) | undefined
    const pending = new Promise<void>((resolve) => {
      resolvePoll = resolve
    })
    function createMsal(store: { setUserToken: (token: unknown) => void; save: () => void }) {
      return {
        doDeviceCodeAuth: () =>
          Promise.resolve({
            user_code: 'ABC',
            device_code: 'DEV',
            verification_uri: 'https://example.com',
            expires_in: 600,
            interval: 5,
            message: ''
          }),
        doPollForDeviceCodeAuth: () =>
          pending.then(() => {
            store.setUserToken(new UserTokenCtor(staleToken))
            store.save()
            return {
              access_token: 'STALE',
              expires_in: 3600,
              ext_expires_in: 3600,
              id_token: '',
              refresh_token: 'STALER',
              scope: 's',
              token_type: 'bearer'
            }
          }),
        getWebToken: () => Promise.reject(new Error('unused')),
        getGssvToken: () => Promise.reject(new Error('unused')),
        getStreamToken: () => Promise.reject(new Error('unused')),
        getMsalToken: () => Promise.reject(new Error('unused'))
      }
    }
    const auth = new XboxAuth(vault, validToken, Date.now, createMsal as never)
    expect(auth.isLinked()).toBe(true)

    const handle = await auth.startLink()
    auth.cancelLink()
    resolvePoll?.()
    await handle.completed

    expect(auth.isLinked()).toBe(true)
    expect(saved?.access_token).toBe('VALID')
  })
})
