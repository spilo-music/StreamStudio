export interface GatewayConfig {
  clientId: string
  clientSecret: string
}

export interface GatewayDependencies {
  config: GatewayConfig
  desktop?: GatewayConfig | null
  fetcher: (url: string, init: RequestInit) => Promise<Response>
}

export interface GatewayReply {
  status: number
  body: string
}

export const TokenPath = '/api/youtube/token'
export const RefreshPath = '/api/youtube/refresh'
export const DesktopTokenPath = '/api/youtube/desktop/token'
export const DesktopRefreshPath = '/api/youtube/desktop/refresh'
export const MaximumBodyBytes = 4096

const GoogleTokenUrl = 'https://oauth2.googleapis.com/token'
const DeviceGrant = 'urn:ietf:params:oauth:grant-type:device_code'
const DeviceCodePattern = /^[A-Za-z0-9._~/+-]{8,512}$/
const RefreshTokenPattern = /^[A-Za-z0-9._~/+-]{8,2048}$/
const AuthorizationCodePattern = /^[A-Za-z0-9._~/+-]{8,512}$/
const CodeVerifierPattern = /^[A-Za-z0-9._~-]{43,128}$/
const LoopbackRedirectPattern = /^http:\/\/127\.0\.0\.1:[0-9]{2,5}$/
export const MaximumReplyBytes = 32768
export const UpstreamTimeoutMs = 10_000
export const PassedStatuses = new Set([400, 401, 403, 428])
const PassedKeys = [
  'access_token',
  'refresh_token',
  'expires_in',
  'token_type',
  'scope',
  'error',
  'error_description',
  'status',
  'message'
]

export function reply(status: number, body: Record<string, unknown>): GatewayReply {
  return { status, body: JSON.stringify(body) }
}

export function failure(status: number, error: string): GatewayReply {
  return reply(status, { error })
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function field(payload: unknown, name: string, pattern: RegExp): string | null {
  if (!isRecord(payload) || Object.keys(payload).length !== 1) {
    return null
  }
  const value = payload[name]
  return typeof value === 'string' && pattern.test(value) ? value : null
}

export function fields(
  payload: unknown,
  patterns: Record<string, RegExp>
): Record<string, string> | null {
  const names = Object.keys(patterns)
  if (!isRecord(payload) || Object.keys(payload).length !== names.length) {
    return null
  }
  const found: Record<string, string> = {}
  for (const name of names) {
    const value = payload[name]
    const pattern = patterns[name]
    if (typeof value !== 'string' || pattern === undefined || !pattern.test(value)) {
      return null
    }
    found[name] = value
  }
  return found
}

export function sanitized(raw: string): Record<string, unknown> | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) {
    return null
  }
  const kept: Record<string, unknown> = {}
  for (const key of PassedKeys) {
    const value = parsed[key]
    if (typeof value === 'string' || typeof value === 'number') {
      kept[key] = value
    }
  }
  return kept
}

export async function handleGatewayRequest(
  dependencies: GatewayDependencies,
  method: string,
  path: string,
  contentType: string,
  rawBody: string
): Promise<GatewayReply> {
  const desktop = path === DesktopTokenPath || path === DesktopRefreshPath
  if (path !== TokenPath && path !== RefreshPath && !desktop) {
    return failure(404, 'not_found')
  }
  if (desktop && (dependencies.desktop ?? null) === null) {
    return failure(404, 'not_found')
  }
  if (method !== 'POST') {
    return failure(405, 'method_not_allowed')
  }
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return failure(415, 'unsupported_media_type')
  }
  if (Buffer.byteLength(rawBody) > MaximumBodyBytes) {
    return failure(413, 'payload_too_large')
  }
  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return failure(400, 'invalid_request')
  }
  const { clientId, clientSecret } = desktop
    ? (dependencies.desktop ?? dependencies.config)
    : dependencies.config
  const form = new URLSearchParams({ client_id: clientId, client_secret: clientSecret })
  if (path === DesktopTokenPath) {
    const found = fields(payload, {
      code: AuthorizationCodePattern,
      codeVerifier: CodeVerifierPattern,
      redirectUri: LoopbackRedirectPattern
    })
    if (found === null) {
      return failure(400, 'invalid_request')
    }
    form.set('code', found['code'] ?? '')
    form.set('code_verifier', found['codeVerifier'] ?? '')
    form.set('redirect_uri', found['redirectUri'] ?? '')
    form.set('grant_type', 'authorization_code')
  } else if (path === TokenPath) {
    const deviceCode = field(payload, 'deviceCode', DeviceCodePattern)
    if (deviceCode === null) {
      return failure(400, 'invalid_request')
    }
    form.set('device_code', deviceCode)
    form.set('grant_type', DeviceGrant)
  } else {
    const refreshToken = field(payload, 'refreshToken', RefreshTokenPattern)
    if (refreshToken === null) {
      return failure(400, 'invalid_request')
    }
    form.set('refresh_token', refreshToken)
    form.set('grant_type', 'refresh_token')
  }
  let response: Response
  try {
    response = await dependencies.fetcher(GoogleTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(UpstreamTimeoutMs)
    })
  } catch {
    return failure(502, 'bad_gateway')
  }
  const text = (await response.text()).slice(0, MaximumReplyBytes)
  const body = sanitized(text)
  if (body === null) {
    return failure(502, 'bad_gateway')
  }
  if (response.ok) {
    return reply(200, body)
  }
  if (PassedStatuses.has(response.status)) {
    return reply(response.status, body)
  }
  return failure(502, 'bad_gateway')
}
