import type { OAuthConfig, ProviderConfig } from './AccountTypes'

function provider(value: unknown, needsSecret: boolean): ProviderConfig | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = value as Record<string, unknown>
  const clientId = typeof record['clientId'] === 'string' ? record['clientId'].trim() : ''
  const clientSecret =
    typeof record['clientSecret'] === 'string' ? record['clientSecret'].trim() : ''
  if (clientId === '' || (needsSecret && clientSecret === '')) {
    return null
  }
  return needsSecret ? { clientId, clientSecret } : { clientId }
}

export function parseOAuthConfig(text: string): OAuthConfig {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { twitch: null, youtube: null }
  }
  const root =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  return { twitch: provider(root['twitch'], false), youtube: provider(root['youtube'], true) }
}

export function loadOAuthConfig(
  candidates: readonly string[],
  read: (path: string) => string | null
): OAuthConfig {
  const merged: OAuthConfig = { twitch: null, youtube: null }
  for (const path of candidates) {
    const text = read(path)
    if (text === null) {
      continue
    }
    const config = parseOAuthConfig(text)
    merged.twitch ??= config.twitch
    merged.youtube ??= config.youtube
  }
  return merged
}
