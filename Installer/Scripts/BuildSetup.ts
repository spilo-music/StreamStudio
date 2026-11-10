import { appendFileSync, createReadStream, createWriteStream, existsSync } from 'node:fs'
import { cp, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import archiver from 'archiver'
import { buildComponents } from './Components'

const root = resolve(import.meta.dirname, '..')
const source = resolve(root, '../Frontend/Release/win-unpacked')
const payload = resolve(root, 'Payload/payload.zip')

async function run(command: string[]): Promise<void> {
  const child = Bun.spawn(command, { cwd: root, stdout: 'inherit', stderr: 'inherit' })
  if ((await child.exited) !== 0) {
    throw new Error(`Command failed: ${command.join(' ')}`)
  }
}

if (!existsSync(resolve(source, 'StreamStudio.exe'))) {
  throw new Error('Build the app first: bun run package in the repository root')
}

const frontend = (await Bun.file(resolve(root, '../Frontend/package.json')).json()) as {
  version: string
}

await run(['bun', 'run', 'build'])
const uninstaller = resolve(source, 'resources/Uninstaller')
await rm(uninstaller, { recursive: true, force: true })
await cp(resolve(root, 'Dist'), uninstaller, { recursive: true })

await buildComponents(source, resolve(root, 'Release/Components'))

await mkdir(resolve(root, 'Payload'), { recursive: true })
{
  await rm(payload, { force: true })
  console.log('Compressing the app')
  await new Promise<void>((resolvePromise, reject) => {
    const output = createWriteStream(payload)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', () => {
      resolvePromise()
    })
    archive.on('error', reject)
    archive.pipe(output)
    archive.glob('**/*', { cwd: source, dot: true, ignore: ['**/obs-bro/**'] })
    void archive.finalize()
  })
}
console.log(`Payload ready: ${String(Math.round(Bun.file(payload).size / 1024 / 1024))} MB`)

await run([
  'bunx',
  '--bun',
  'electron-builder',
  '--config',
  'ElectronBuilder.json',
  '--win',
  `--config.extraMetadata.version=${frontend.version}`
])

const setup = resolve(root, `Release/StreamStudio-Setup-${frontend.version}.exe`)
console.log('Attaching the app to the installer')
async function attach(): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const output = createWriteStream(setup, { flags: 'a' })
    const input = createReadStream(payload)
    input.on('error', reject)
    output.on('error', reject)
    output.on('close', () => {
      resolvePromise()
    })
    input.pipe(output)
  })
}
const sizeBefore = Bun.file(setup).size
for (let attempt = 1; ; attempt += 1) {
  try {
    await attach()
    break
  } catch (error) {
    if (attempt >= 20) {
      throw error
    }
    console.log('The installer file is busy, trying again')
    await Bun.sleep(3000)
  }
}
const footer = Buffer.alloc(8)
footer.writeBigUInt64LE(BigInt(Bun.file(payload).size))
appendFileSync(
  setup,
  Buffer.concat([footer, Buffer.from('SSPAYLOAD1' + String.fromCharCode(0).repeat(6), 'latin1')])
)
console.log(
  `Installer ready: ${setup} (${String(Bun.file(setup).size - sizeBefore)} bytes attached)`
)
