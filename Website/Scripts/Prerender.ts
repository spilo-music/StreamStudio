import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const serverFolder = join(root, '.prerender')
const distFolder = join(root, 'Dist')
const page = join(distFolder, 'index.html')
const placeholder = '<div id="app"></div>'
const fragmentMarkers = /<!--\[-->|<!--\]-->|<!---->/g

const build = Bun.spawn(
  ['bunx', '--bun', 'vite', 'build', '--ssr', 'Source/Server.ts', '--outDir', '.prerender'],
  { cwd: root, stdout: 'ignore', stderr: 'inherit' }
)

if ((await build.exited) !== 0) {
  throw new Error('The server build of the page failed')
}

const entry = pathToFileURL(join(serverFolder, 'Server.js')).href
const { render } = (await import(entry)) as { render: () => Promise<string> }
const markup = (await render()).replace(fragmentMarkers, '')
const html = readFileSync(page, 'utf8')

if (!html.includes(placeholder)) {
  throw new Error('The built page has no mount point to fill')
}

writeFileSync(page, html.replace(placeholder, markup))

const emitted = join(serverFolder, 'assets')
if (existsSync(emitted)) {
  cpSync(emitted, join(distFolder, 'assets'), {
    recursive: true,
    filter: (path) => !path.endsWith('.js') && !path.endsWith('.css')
  })
}

rmSync(serverFolder, { recursive: true, force: true })
console.log(`Prerendered ${String(markup.length)} characters into Dist/index.html`)
