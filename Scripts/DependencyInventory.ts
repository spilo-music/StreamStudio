import { existsSync, readFileSync } from 'node:fs'

const read = (file: string) => readFileSync(file, 'utf8')
function run(...args: string[]) {
  const cmd = Bun.spawnSync(args, { maxBuffer: 32 * 1024 * 1024 })
  if (cmd.exitCode !== 0) throw new Error(cmd.stderr.toString())
  return cmd.stdout.toString()
}
const host = run('rustc', '-vV').match(/^host: (.+)$/m)?.[1]
if (!host) throw new Error('Missing rustc host')
const meta = JSON.parse(
  run(
    'cargo',
    'metadata',
    '--locked',
    '--offline',
    '--format-version',
    '1',
    '--filter-platform',
    host
  )
)
const inventory: { project: string; package: string; license: string | null }[] = []
for (const pkg of meta.packages) {
  if (pkg.source)
    inventory.push({
      project: host,
      package: pkg.name + '@' + pkg.version,
      license: pkg.license ?? null
    })
}
for (const dir of ['.', 'Frontend', 'Server']) {
  const lock = Bun.JSONC.parse(read(dir + '/bun.lock')) as {
    packages: Record<string, [string, string, { os?: string; cpu?: string }]>
  }
  const installed = new Map<string, string | null>()
  for (const [path, [resolved, , platform]] of Object.entries(lock.packages)) {
    const parts = path.match(/(?:@[^/]+\/)?[^/]+/g)
    const file = dir + '/node_modules/' + parts?.join('/node_modules/') + '/package.json'
    if (!existsSync(file)) {
      if (platform.os || platform.cpu) continue
      throw new Error('Missing ' + resolved + ' in ' + dir)
    }
    const pkg = JSON.parse(read(file))
    if (pkg.name + '@' + pkg.version !== resolved)
      throw new Error('Run bun install --frozen-lockfile in ' + dir)
    installed.set(
      resolved,
      typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? null)
    )
  }
  if (!installed.size) throw new Error('Missing dependencies in ' + dir)
  for (const [name, license] of installed) inventory.push({ project: dir, package: name, license })
}
console.log(JSON.stringify(inventory, null, 2))
