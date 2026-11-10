import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import archiver from 'archiver'

interface ComponentSpec {
  name: 'app' | 'backend' | 'uninstaller'
  paths: string[]
}

export interface BuiltComponent {
  name: ComponentSpec['name']
  file: string
  size: number
  sha512: string
  contentHash: string
  replace: string[]
}

export interface BuiltComponents {
  runtime: string
  components: BuiltComponent[]
}

const Specs: ComponentSpec[] = [
  { name: 'app', paths: ['resources/app.asar', 'resources/oauth.default.json'] },
  { name: 'backend', paths: ['resources/Backend'] },
  { name: 'uninstaller', paths: ['resources/Uninstaller'] }
]

function skipped(path: string): boolean {
  return path.split('/').includes('obs-bro')
}

async function walk(base: string, current: string, found: string[]): Promise<void> {
  const info = await stat(current)
  const name = relative(base, current).split(sep).join('/')
  if (info.isDirectory()) {
    for (const entry of (await readdir(current)).sort()) {
      await walk(base, join(current, entry), found)
    }
  } else if (!skipped(name)) {
    found.push(name)
  }
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256')
    const input = createReadStream(path)
    input.on('error', reject)
    input.on('data', (chunk) => {
      hash.update(chunk)
    })
    input.on('end', () => {
      resolvePromise(hash.digest('hex'))
    })
  })
}

async function contentHash(source: string, files: string[]): Promise<string> {
  const overall = createHash('sha256')
  for (const file of [...files].sort()) {
    const info = await stat(join(source, file))
    overall.update(`${file}\0${String(info.size)}\0${await hashFile(join(source, file))}\n`)
  }
  return overall.digest('hex')
}

async function filesOf(source: string, spec: ComponentSpec): Promise<string[]> {
  const found: string[] = []
  for (const path of spec.paths) {
    if (existsSync(join(source, path))) {
      await walk(source, join(source, path), found)
    }
  }
  return found
}

async function runtimeFiles(source: string): Promise<string[]> {
  const found: string[] = []
  for (const entry of (await readdir(source)).sort()) {
    if (entry !== 'resources' && entry !== 'StreamStudio.exe') {
      await walk(source, join(source, entry), found)
    }
  }
  return found
}

async function writeZip(source: string, files: string[], target: string): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const output = createWriteStream(target)
    const archive = archiver('zip', { zlib: { level: 6 } })
    output.on('close', () => {
      resolvePromise()
    })
    archive.on('error', reject)
    archive.pipe(output)
    for (const file of files) {
      archive.file(join(source, file), { name: file, date: new Date(0) })
    }
    void archive.finalize()
  })
}

function hashFileSha512(path: string): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha512')
    const input = createReadStream(path)
    input.on('error', reject)
    input.on('data', (chunk) => {
      hash.update(chunk)
    })
    input.on('end', () => {
      resolvePromise(hash.digest('hex'))
    })
  })
}

export async function buildComponents(
  source: string,
  outDirectory: string
): Promise<BuiltComponents> {
  await mkdir(outDirectory, { recursive: true })
  const runtime = await contentHash(source, await runtimeFiles(source))
  const components: BuiltComponent[] = []
  for (const spec of Specs) {
    const files = await filesOf(source, spec)
    if (files.length === 0) {
      throw new Error(`The ${spec.name} component has no files`)
    }
    const hash = await contentHash(source, files)
    const file = `${spec.name}-${hash.slice(0, 16)}.zip`
    const target = resolve(outDirectory, file)
    if (!existsSync(target)) {
      console.log(`Packing the ${spec.name} update`)
      await writeZip(source, files, target)
    }
    components.push({
      name: spec.name,
      file,
      size: (await stat(target)).size,
      sha512: await hashFileSha512(target),
      contentHash: hash,
      replace: spec.paths.filter((path) =>
        files.some((entry) => entry === path || entry.startsWith(`${path}/`))
      )
    })
  }
  const result = { runtime, components }
  await writeFile(resolve(outDirectory, 'index.json'), JSON.stringify(result, null, 2))
  const state = {
    runtime,
    components: Object.fromEntries(components.map((entry) => [entry.name, entry.contentHash]))
  }
  await writeFile(resolve(source, 'resources/components.json'), JSON.stringify(state))
  return result
}
