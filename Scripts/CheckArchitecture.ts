import { existsSync, readFileSync } from 'node:fs'

const read = (path: string) => readFileSync(path, 'utf8')
const errors: string[] = []
function checkDependency(name: string, path: string) {
  // electron-to-chromium is browser compatibility data used by Browserslist.
  if (
    /^(?:electron|electron-builder|electron-prebuilt|@electron\/.*|@electron-forge\/.*|libobs(?:[-_].*)?|obs|obs-studio|obs-studio-node|obs-sys|obs-wrapper)$/i.test(
      name
    )
  )
    errors.push(path + ' depends on ' + name)
}
for (const dir of ['', 'Frontend/', 'Server/']) {
  const manifest = JSON.parse(read(dir + 'package.json'))
  for (const section of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies'
  ])
    for (const name of Object.keys(manifest[section] ?? {}))
      checkDependency(name, dir + 'package.json')
  const lock = Bun.JSONC.parse(read(dir + 'bun.lock')) as { packages: Record<string, [string]> }
  for (const [resolved] of Object.values(lock.packages))
    checkDependency(resolved.slice(0, resolved.lastIndexOf('@')), dir + 'bun.lock')
}
const { package: packages } = Bun.TOML.parse(read('Cargo.lock')) as { package: { name: string }[] }
for (const { name } of packages) checkDependency(name, 'Cargo.lock')

// Use Cargo's resolved package names so dependency aliases cannot hide a reverse edge.
const metadata = Bun.spawnSync([
  'cargo',
  'metadata',
  '--locked',
  '--no-deps',
  '--format-version',
  '1'
])
if (metadata.exitCode !== 0) throw Error(metadata.stderr.toString())
const workspace = JSON.parse(metadata.stdout.toString()) as {
  packages: { name: string; dependencies: { name: string }[] }[]
}
for (const { name, dependencies } of workspace.packages) {
  for (const dep of dependencies) {
    checkDependency(dep.name, name)
    if (name !== 'streamstudio' && /^(?:tauri(?:-|$)|streamstudio$)/.test(dep.name))
      errors.push(name + ' imports desktop dependency ' + dep.name)
    if (
      name === 'studio-engine' &&
      /^(?:studio-macos|objc2|apple-cf|avassetwriter|screencapturekit|videotoolbox)/.test(dep.name)
    )
      errors.push('Platform dependency in engine: ' + dep.name)
  }
}
for (const path of ['Frontend/Source/Main', 'Frontend/Source/Preload'])
  if (existsSync(path)) errors.push('Legacy desktop directory: ' + path)
for (const file of new Bun.Glob('Frontend/Source/**/*.{ts,vue,js}').scanSync('.')) {
  if (
    /\b(?:ipcRenderer|ipcMain|contextBridge)\b|\bwindow\.desktop\b|['"](?:electron(?:\/[^'"]*)?|[^'"]*Tests\/Migration\/[^'"]*)['"]/.test(
      read(file)
    )
  )
    errors.push('Legacy bridge or test import in ' + file)
}
if (errors.length) throw Error(errors.join('\n'))
console.log('Architecture checks passed')
