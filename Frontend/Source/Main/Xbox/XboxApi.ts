import type { XboxConsole, XboxQuality } from '@Common/XboxContract'

export type XboxFetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface WebToken {
  uhs: string
  token: string
}

export interface StreamHost {
  host: string
  gsToken: string
}

export interface SessionStart {
  sessionPath: string
}

export type SessionState = string

export class XboxApiError extends Error {
  public constructor(
    message: string,
    public readonly status: number
  ) {
    super(message)
  }
}

const ClientName = 'XboxComBrowser'

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

export function deviceInfo(quality: XboxQuality): string {
  return JSON.stringify({
    appInfo: {
      env: {
        clientAppId: 'www.xbox.com',
        clientAppType: 'browser',
        clientAppVersion: '21.1.98',
        clientSdkVersion: '8.5.3',
        httpEnvironment: 'prod',
        sdkInstallId: ''
      }
    },
    dev: {
      hw: { make: 'Microsoft', model: 'unknown', sdktype: 'web' },
      os: {
        name: quality === 1080 ? 'windows' : 'android',
        ver: '22631.2715',
        platform: 'desktop'
      },
      displayInfo: {
        dimensions: { widthInPixels: 1920, heightInPixels: 1080 },
        pixelDensity: { dpiX: 2, dpiY: 2 }
      },
      browser: { browserName: 'chrome', browserVersion: '119.0' }
    }
  })
}

export function sessionBody(consoleId: string): string {
  return JSON.stringify({
    clientSessionId: '',
    titleId: '',
    systemUpdateGroup: '',
    settings: {
      nanoVersion: 'V3;WebrtcTransport.dll',
      enableOptionalDataCollection: false,
      enableTextToSpeech: false,
      highContrast: 0,
      locale: 'en-US',
      useIceConnection: false,
      timezoneOffsetMinutes: 0,
      sdkType: 'web',
      osName: 'windows'
    },
    serverId: consoleId,
    fallbackRegionNames: []
  })
}

export function sdpBody(sdp: string): string {
  return JSON.stringify({
    messageType: 'offer',
    sdp,
    requestId: '1',
    configuration: {
      chatConfiguration: {
        bytesPerSample: 2,
        expectedClipDurationMs: 20,
        format: { codec: 'opus', container: 'webm' },
        numChannels: 1,
        sampleFrequencyHz: 24000
      },
      chat: { minVersion: 1, maxVersion: 1 },
      control: { minVersion: 1, maxVersion: 3 },
      input: { minVersion: 1, maxVersion: 9 },
      message: { minVersion: 1, maxVersion: 1 },
      reliableinput: { minVersion: 9, maxVersion: 9 },
      unreliableinput: { minVersion: 9, maxVersion: 9 }
    }
  })
}

export class XboxApi {
  public constructor(private readonly fetcher: XboxFetcher) {}

  private xblHeaders(web: WebToken, contract: string): Record<string, string> {
    return {
      Authorization: `XBL3.0 x=${web.uhs};${web.token}`,
      'x-xbl-contract-version': contract,
      Accept: 'application/json',
      'Accept-Language': 'en-US'
    }
  }

  public async gamertag(web: WebToken): Promise<string> {
    const response = await this.fetcher(
      'https://profile.xboxlive.com/users/me/profile/settings?settings=Gamertag',
      { headers: this.xblHeaders(web, '2') }
    )
    if (!response.ok) {
      throw new XboxApiError('Could not read the Xbox profile', response.status)
    }
    const body = record(await response.json())
    const users = Array.isArray(body['profileUsers']) ? body['profileUsers'] : []
    const settings = record(users[0])['settings']
    const found = (Array.isArray(settings) ? settings : [])
      .map(record)
      .find((entry) => entry['id'] === 'Gamertag')
    return text(found?.['value'])
  }

  public async consoles(web: WebToken): Promise<XboxConsole[]> {
    const response = await this.fetcher(
      'https://xccs.xboxlive.com/lists/devices?queryCurrentDevice=false&includeStorageDevices=true',
      { headers: { ...this.xblHeaders(web, '4'), skillplatform: 'RemoteManagement' } }
    )
    if (!response.ok) {
      throw new XboxApiError('Could not list your consoles', response.status)
    }
    const body = record(await response.json())
    const list = Array.isArray(body['result']) ? body['result'] : []
    return list
      .map(record)
      .map((entry) => ({
        id: text(entry['id']),
        name: text(entry['name']),
        powerState: text(entry['powerState']),
        consoleType: text(entry['consoleType'])
      }))
      .filter((entry) => entry.id !== '')
  }

  public async streamingConsoles(target: StreamHost): Promise<XboxConsole[]> {
    const response = await this.fetcher(`https://${target.host}/v6/servers/home`, {
      headers: this.streamHeaders(target.gsToken, 1080)
    })
    if (!response.ok) {
      throw new XboxApiError(
        `The streaming service answered ${String(response.status)}`,
        response.status
      )
    }
    const body = record(await response.json())
    const list = Array.isArray(body['results']) ? body['results'] : []
    return list
      .map(record)
      .map((entry) => ({
        id: text(entry['serverId']),
        name: text(entry['deviceName']),
        powerState: text(entry['powerState']),
        consoleType: text(entry['consoleType'])
      }))
      .filter((entry) => entry.id !== '')
  }

  private streamHeaders(gsToken: string, quality: XboxQuality): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Gssv-Client': ClientName,
      'X-MS-Device-Info': deviceInfo(quality),
      Authorization: `Bearer ${gsToken}`
    }
  }

  private async call(
    target: StreamHost,
    quality: XboxQuality,
    method: string,
    path: string,
    body?: string
  ): Promise<{ status: number; data: Record<string, unknown> }> {
    const init: RequestInit = { method, headers: this.streamHeaders(target.gsToken, quality) }
    if (body !== undefined) {
      init.body = body
    }
    const response = await this.fetcher(`https://${target.host}${path}`, init)
    if (!response.ok) {
      throw new XboxApiError(
        `The Xbox service answered ${String(response.status)}`,
        response.status
      )
    }
    let data: Record<string, unknown> = {}
    try {
      data = record(await response.json())
    } catch {
      data = {}
    }
    return { status: response.status, data }
  }

  public async startSession(
    target: StreamHost,
    consoleId: string,
    quality: XboxQuality
  ): Promise<SessionStart> {
    const { data } = await this.call(
      target,
      quality,
      'POST',
      '/v5/sessions/home/play',
      sessionBody(consoleId)
    )
    const sessionPath = text(data['sessionPath'])
    if (sessionPath === '') {
      throw new XboxApiError('The Xbox service did not start a session', 0)
    }
    return { sessionPath }
  }

  public async sessionState(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string
  ): Promise<SessionState> {
    const { data } = await this.call(target, quality, 'GET', `/${sessionPath}/state`)
    return text(data['state'])
  }

  public async connectUser(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string,
    userToken: string
  ): Promise<void> {
    await this.call(
      target,
      quality,
      'POST',
      `/${sessionPath}/connect`,
      JSON.stringify({ userToken })
    )
  }

  public async exchangeSdp(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string,
    offerSdp: string,
    attempts = 40,
    delayMs = 500
  ): Promise<string> {
    await this.call(target, quality, 'POST', `/${sessionPath}/sdp`, sdpBody(offerSdp))
    for (let index = 0; index < attempts; index += 1) {
      const { status, data } = await this.call(target, quality, 'GET', `/${sessionPath}/sdp`)
      const exchange = text(data['exchangeResponse'])
      if (status === 200 && exchange !== '') {
        const parsed = record(JSON.parse(exchange))
        const answer = text(parsed['sdp'])
        if (answer === '') {
          throw new XboxApiError('The console sent an empty answer', 0)
        }
        return answer
      }
      await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, delayMs))
    }
    throw new XboxApiError('The console did not answer in time', 0)
  }

  public async exchangeIce(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string,
    candidates: string[],
    attempts = 40,
    delayMs = 500
  ): Promise<unknown[]> {
    await this.call(target, quality, 'POST', `/${sessionPath}/ice`, JSON.stringify({ candidates }))
    for (let index = 0; index < attempts; index += 1) {
      const { status, data } = await this.call(target, quality, 'GET', `/${sessionPath}/ice`)
      const exchange = text(data['exchangeResponse'])
      if (status === 200 && exchange !== '') {
        const parsed: unknown = JSON.parse(exchange)
        return Array.isArray(parsed) ? (parsed as unknown[]) : []
      }
      await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, delayMs))
    }
    throw new XboxApiError('The console did not answer in time', 0)
  }

  public async keepalive(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string
  ): Promise<void> {
    await this.call(target, quality, 'POST', `/${sessionPath}/keepalive`, JSON.stringify({}))
  }

  public async stopSession(
    target: StreamHost,
    quality: XboxQuality,
    sessionPath: string
  ): Promise<void> {
    await this.call(target, quality, 'DELETE', `/${sessionPath}`)
  }
}
