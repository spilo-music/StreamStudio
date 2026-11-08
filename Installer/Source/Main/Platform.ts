import { execFile } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { app, shell } from 'electron'
import type { ProcessService, ShortcutService } from './InstallEngine'
import type { CommandResult, CommandRunner } from './Registry'

export const runCommand: CommandRunner = (file, args) =>
  new Promise<CommandResult>((resolvePromise) => {
    execFile(file, args, { windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
      const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1
      resolvePromise({ code, stdout })
    })
  })

export const shortcutService: ShortcutService = {
  create(shortcutPath, target, description) {
    mkdirSync(dirname(shortcutPath), { recursive: true })
    shell.writeShortcutLink(shortcutPath, 'create', {
      target,
      cwd: dirname(target),
      description,
      icon: target,
      iconIndex: 0
    })
  },
  remove(shortcutPath) {
    rmSync(shortcutPath, { force: true })
  }
}

function quote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

const ProcessNames = ['StreamStudio', 'StreamStudioBackend', 'obs-browser-page', 'obs-ffmpeg-mux']

export function stopScript(dir: string, keep: readonly number[]): string {
  const prefix = quote(dir.replace(/[\\/]+$/, '') + '\\')
  const names = ProcessNames.map((name) => quote(name)).join(',')
  return [
    `$dir = ${prefix}`,
    `$keep = @(${keep.join(',')})`,
    `Get-Process -Name ${names} -ErrorAction SilentlyContinue | Where-Object {`,
    '  $_.Path -and $_.Path.StartsWith($dir, [System.StringComparison]::OrdinalIgnoreCase) -and',
    '  ($keep -notcontains $_.Id)',
    '} | Stop-Process -Force -ErrorAction SilentlyContinue'
  ].join('\n')
}

async function anyRunning(): Promise<boolean> {
  for (const name of ProcessNames.slice(0, 2)) {
    const result = await runCommand('tasklist.exe', ['/NH', '/FI', `IMAGENAME eq ${name}.exe`])
    if (result.stdout.toLowerCase().includes(`${name.toLowerCase()}.exe`)) {
      return true
    }
  }
  return false
}

export const processService: ProcessService = {
  async stopApp(dir) {
    if (!(await anyRunning())) {
      return
    }
    const keep = [process.pid, ...app.getAppMetrics().map((metric) => metric.pid)]
    await runCommand('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      stopScript(dir, keep)
    ])
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 600))
  }
}
