import { createPrivateKey, sign } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseManifest } from '../../Frontend/Source/Main/Updates/UpdateManifest'
import { UpdatePublicKey } from '../../Frontend/Source/Main/Updates/UpdatePublicKey'
import { verifyManifest } from '../../Frontend/Source/Main/Updates/UpdateSignature'
import type { BuiltComponents } from './Components'

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback
}

const root = resolve(import.meta.dirname, '..')
const keyPath =
  option('key', '') !== ''
    ? option('key', '')
    : (process.env['STREAMSTUDIO_UPDATE_KEY'] ??
      join(homedir(), '.streamstudio', 'update-signing.pem'))
const notes = option('notes', '')
const installerUrl = option('installer-url', '')
const components = resolve(root, 'Release/Components')
const output = resolve(root, 'Release/Updates')

if (!existsSync(keyPath)) {
  throw new Error(
    `The signing key was not found at ${keyPath}. Run bun Scripts/GenerateUpdateKey.ts first.`
  )
}
if (!existsSync(resolve(components, 'index.json'))) {
  throw new Error('Build the installer first: bun run package in the repository root')
}

const frontend = JSON.parse(readFileSync(resolve(root, '../Frontend/package.json'), 'utf8')) as {
  version: string
}
const built = JSON.parse(readFileSync(resolve(components, 'index.json'), 'utf8')) as BuiltComponents

const manifestText =
  JSON.stringify(
    {
      schema: 1,
      version: frontend.version,
      publishedAt: new Date().toISOString(),
      notes,
      installerUrl,
      runtime: built.runtime,
      components: built.components
    },
    null,
    2
  ) + '\n'
const manifest = parseManifest(manifestText)

const bytes = Buffer.from(manifestText, 'utf8')
const signature = sign(null, bytes, createPrivateKey(readFileSync(keyPath, 'utf8'))).toString(
  'base64'
)
if (!verifyManifest(bytes, signature, UpdatePublicKey)) {
  throw new Error('The signing key does not match the public key built into the app')
}

rmSync(output, { recursive: true, force: true })
mkdirSync(output, { recursive: true })
writeFileSync(resolve(output, 'latest.json'), bytes)
writeFileSync(resolve(output, 'latest.json.sig'), signature)
for (const component of manifest.components) {
  copyFileSync(resolve(components, component.file), resolve(output, component.file))
}
console.log(`Update ${manifest.version} is ready in ${output}`)
for (const component of manifest.components) {
  console.log(`  ${component.name}: ${String(Math.round(component.size / 1024 / 1024))} MB`)
}
