import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const source = resolve(root, 'oauth.local.json')
const target = resolve(root, 'Frontend', 'Resources', 'oauth.default.json')

function publicId(value: unknown, key: string): string {
  if (typeof value !== 'object' || value === null) {
    return ''
  }
  const id = (value as Record<string, unknown>)[key]
  return typeof id === 'string' ? id.trim() : ''
}

function clientId(value: unknown): string {
  return publicId(value, 'clientId')
}

if (existsSync(source)) {
  const parsed: unknown = JSON.parse(readFileSync(source, 'utf8'))
  const record =
    typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
  const bundled = {
    twitch: { clientId: clientId(record['twitch']) },
    youtube: {
      clientId: clientId(record['youtube']),
      desktopClientId: publicId(record['youtube'], 'desktopClientId')
    }
  }
  writeFileSync(target, `${JSON.stringify(bundled, null, 2)}\n`)
  console.log('Bundled the public client ids. Client secrets are never bundled.')
} else {
  rmSync(target, { force: true })
  console.warn(
    'oauth.local.json was not found, so the app will ship without Twitch and YouTube sign-in.'
  )
}
