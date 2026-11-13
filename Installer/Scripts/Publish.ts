import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseManifest } from '../../Frontend/Source/Main/Updates/UpdateManifest'
import { UpdatePublicKey } from '../../Frontend/Source/Main/Updates/UpdatePublicKey'
import { verifyManifest } from '../../Frontend/Source/Main/Updates/UpdateSignature'

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback
}

const host = option('host', process.env['STREAMSTUDIO_UPDATE_HOST'] ?? 'deploy@212.73.137.229')
const identity = option('identity', join(homedir(), '.ssh', 'streamstudio_vps'))
const remoteRoot = option('remote', '/srv/streamstudio-updates')
const publicUrl = option('url', 'https://updates.strmstudio.hu/')
const source = resolve(import.meta.dirname, '../Release/Updates')
const installerName = 'StreamStudio-Setup.exe'

async function run(command: string[]): Promise<void> {
  const child = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' })
  if ((await child.exited) !== 0) {
    throw new Error(`Command failed: ${command[0] ?? ''}`)
  }
}

const sshOptions = ['-i', identity, '-o', 'BatchMode=yes']

if (!existsSync(resolve(source, 'latest.json'))) {
  throw new Error('Run bun Scripts/Release.ts first.')
}
const manifestBytes = readFileSync(resolve(source, 'latest.json'))
const signature = readFileSync(resolve(source, 'latest.json.sig'), 'utf8')
if (!verifyManifest(manifestBytes, signature, UpdatePublicKey)) {
  throw new Error('The local manifest is not signed with the key built into the app.')
}
const manifest = parseManifest(manifestBytes.toString('utf8'))
const zips = readdirSync(source).filter((name) => name.endsWith('.zip'))

console.log(`Publishing version ${manifest.version} to ${host}`)
await run([
  'scp',
  ...sshOptions,
  ...zips.map((name) => resolve(source, name)),
  `${host}:${remoteRoot}/`
])
await run([
  'scp',
  ...sshOptions,
  resolve(source, 'latest.json'),
  `${host}:${remoteRoot}/latest.json.new`
])
await run([
  'scp',
  ...sshOptions,
  resolve(source, 'latest.json.sig'),
  `${host}:${remoteRoot}/latest.json.sig.new`
])
await run([
  'ssh',
  ...sshOptions,
  host,
  `cd ${remoteRoot} && chmod 644 *.zip latest.json.new latest.json.sig.new && mv -f latest.json.sig.new latest.json.sig && mv -f latest.json.new latest.json`
])

const installer = resolve(
  import.meta.dirname,
  `../Release/StreamStudio-Setup-${manifest.version}.exe`
)
if (existsSync(installer)) {
  await run(['scp', ...sshOptions, installer, `${host}:${remoteRoot}/${installerName}.new`])
  await run([
    'ssh',
    ...sshOptions,
    host,
    `cd ${remoteRoot} && chmod 644 ${installerName}.new && mv -f ${installerName}.new ${installerName}`
  ])
} else {
  console.warn(`No installer found for ${manifest.version}, the download link was not updated.`)
}

const base = publicUrl.endsWith('/') ? publicUrl : `${publicUrl}/`
const remoteManifest = Buffer.from(await (await fetch(`${base}latest.json`)).arrayBuffer())
const remoteSignature = await (await fetch(`${base}latest.json.sig`)).text()
if (!verifyManifest(remoteManifest, remoteSignature, UpdatePublicKey)) {
  throw new Error('The published manifest did not verify. Do not announce this release.')
}
for (const component of manifest.components) {
  const head = await fetch(`${base}${component.file}`, { method: 'HEAD' })
  if (!head.ok || Number(head.headers.get('content-length')) !== component.size) {
    throw new Error(`The published file ${component.file} is missing or has the wrong size.`)
  }
}
if (existsSync(installer)) {
  const head = await fetch(`${base}${installerName}`, { method: 'HEAD' })
  if (!head.ok || Number(head.headers.get('content-length')) !== statSync(installer).size) {
    throw new Error('The published installer is missing or has the wrong size.')
  }
}
console.log(`Version ${manifest.version} is live at ${base}latest.json`)
