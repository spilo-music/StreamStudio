import {
  failure,
  field,
  MaximumBodyBytes,
  MaximumReplyBytes,
  PassedStatuses,
  reply,
  sanitized,
  UpstreamTimeoutMs
} from './YoutubeGateway'
import type { GatewayDependencies, GatewayReply } from './YoutubeGateway'

export const TwitchTokenPath = '/api/twitch/token'
export const TwitchRefreshPath = '/api/twitch/refresh'
export const TwitchRedirectUri = 'http://localhost'

const TwitchTokenUrl = 'https://id.twitch.tv/oauth2/token'
const CodePattern = /^[A-Za-z0-9]{10,128}$/
const RefreshTokenPattern = /^[A-Za-z0-9._~/+%-]{8,512}$/

export async function handleTwitchRequest(
  dependencies: GatewayDependencies,
  method: string,
  path: string,
  contentType: string,
  rawBody: string
): Promise<GatewayReply> {
  if (path !== TwitchTokenPath && path !== TwitchRefreshPath) {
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
  const { clientId, clientSecret } = dependencies.config
  const form = new URLSearchParams({ client_id: clientId, client_secret: clientSecret })
  if (path === TwitchTokenPath) {
    const code = field(payload, 'code', CodePattern)
    if (code === null) {
      return failure(400, 'invalid_request')
    }
    form.set('code', code)
    form.set('grant_type', 'authorization_code')
    form.set('redirect_uri', TwitchRedirectUri)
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
    response = await dependencies.fetcher(TwitchTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(UpstreamTimeoutMs)
    })
  } catch {
    return failure(502, 'bad_gateway')
  }
  const body = sanitized((await response.text()).slice(0, MaximumReplyBytes))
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
