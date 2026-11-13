import type { StreamPreparation } from './AccountTypes'

const PushUrl = /rtmps?:\/\/[^\s"'\\<>]+/i
const PushFields = ['rtmp_push_url', 'rtmp_push_url_hevc', 'push_url']

export function splitPushUrl(raw: string): StreamPreparation | null {
  const cleaned = raw.replace(/\\u0026/g, '&').replace(/&amp;/g, '&')
  const match = PushUrl.exec(cleaned)
  if (match === null) {
    return null
  }
  const full = match[0]
  const cut = full.lastIndexOf('/')
  const schemeEnd = full.indexOf('://') + 3
  if (cut < schemeEnd || cut === full.length - 1) {
    return null
  }
  return { url: full.slice(0, cut), key: full.slice(cut + 1) }
}

function fromObject(value: unknown, depth: number): string | null {
  if (depth > 6 || typeof value !== 'object' || value === null) {
    return null
  }
  const record = value as Record<string, unknown>
  for (const field of PushFields) {
    const direct = record[field]
    if (typeof direct === 'string' && direct !== '') {
      return direct
    }
  }
  for (const child of Object.values(record)) {
    const found = fromObject(child, depth + 1)
    if (found !== null) {
      return found
    }
  }
  return null
}

export function findStreamEndpoint(body: string): StreamPreparation | null {
  try {
    const found = fromObject(JSON.parse(body), 0)
    if (found !== null) {
      return splitPushUrl(found)
    }
  } catch {
    return splitPushUrl(body)
  }
  return null
}

export function pairFromFields(values: readonly string[]): StreamPreparation | null {
  const trimmed = values.map((value) => value.trim()).filter((value) => value !== '')
  const server = trimmed.find((value) => /^rtmps?:\/\//i.test(value))
  if (server === undefined) {
    return null
  }
  if (server.includes('?')) {
    return splitPushUrl(server)
  }
  const key = trimmed.find((value) => value !== server && !/\s/.test(value) && value.length >= 8)
  return key === undefined ? splitPushUrl(server) : { url: server.replace(/\/$/, ''), key }
}
