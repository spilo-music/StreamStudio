import { openSync, closeSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
if (args.length > 1 || args.some((arg) => !['--quick', '--lint'].includes(arg))) {
  console.error('Usage: bun run check:local [--quick | --lint]')
  process.exit(2)
}
const logs = mkdtempSync(join(tmpdir(), 'StreamStudio-'))
async function check(name: string, cmd: string[], cwd = '.', marker?: string) {
  const started = performance.now()
  const path = join(logs, name + '.log')
  const fd = openSync(path, 'w')
  const child = Bun.spawn(cmd, {
    cwd,
    stdout: fd,
    stderr: fd,
    timeout: marker ? 60000 : 300000
  })
  closeSync(fd)
  const code = await child.exited
  const output = await Bun.file(path).text()
  if (code !== 0 || (marker && !output.includes(marker))) {
    console.error(name + ' failed (' + (child.signalCode ?? code) + '). Logs: ' + logs)
    console.error(output.trim().split('\n').slice(-14).join('\n'))
    process.exit(1)
  }
  const summary = output
    .split('\n')
    .filter((line) => /^(test result:| *\d+ (pass|skip|fail)$)/.test(line))
    .map((line) => line.replace(/^test result: ok. /, '').split('; 0 measured')[0])
    .filter((line) => !line.startsWith('0 passed; 0 failed; 0 ignored'))
  console.log(
    name,
    ((performance.now() - started) / 1000).toFixed(1) + 's',
    summary.join(' ').trim()
  )
}

await check('Architecture', ['bun', 'run', 'check:architecture'])
if (args.includes('--quick')) {
  await check(
    'Adapter',
    [
      'bun',
      'test',
      'NativeStudio',
      'SceneCollection',
      'ProfileStorage',
      'StudioProfile',
      'StudioEditing',
      'NativeFilters',
      'RecordingProfiles',
      'VideoProfile',
      'Destinations'
    ],
    'Frontend'
  )
  await check('Engine', ['cargo', 'test', '--locked', '-p', 'studio-engine'])
} else {
  await check('Renderer', ['bun', 'run', 'ui'])
  await check('Frontend', ['bun', 'test'], 'Frontend')
  await check('Rust', ['cargo', 'test', '--workspace', '--locked'])
  await check('Desktop', ['cargo', 'build', '--locked', '--bin', 'StreamStudio'])
  await check(
    'WebView',
    ['target/debug/StreamStudio', '--ui-test'],
    '.',
    'StreamStudio UI checks passed'
  )
  if (args.includes('--lint')) await check('Lint', ['bun', 'run', 'lint'])
}
rmSync(logs, { recursive: true })
