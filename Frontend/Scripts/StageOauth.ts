import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const source = resolve(root, 'oauth.local.json')
const target = resolve(root, 'Frontend', 'Resources', 'oauth.default.json')

if (existsSync(source)) {
  copyFileSync(source, target)
  console.log('Bundled oauth.local.json as the default sign-in configuration.')
} else {
  rmSync(target, { force: true })
  console.warn(
    'oauth.local.json was not found, so the app will ship without Twitch and YouTube sign-in.'
  )
}
