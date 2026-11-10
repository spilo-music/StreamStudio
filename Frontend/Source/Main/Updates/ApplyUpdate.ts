import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import script from './ApplyUpdate.ps1' with { type: 'text' }

export interface ApplyRequest {
  installDirectory: string
  stageRoot: string
  stageDirectory: string
  executable: string
  processId: number
  version: string
  arguments: string[]
}

const Bom = String.fromCharCode(0xfeff)

export const ResultFileName = 'result.json'

export function writeApplyFiles(request: ApplyRequest): void {
  mkdirSync(request.stageRoot, { recursive: true })
  writeFileSync(join(request.stageRoot, 'ApplyUpdate.ps1'), `${Bom}${script}`, 'utf8')
  writeFileSync(
    join(request.stageRoot, 'apply-config.json'),
    JSON.stringify({
      installDir: request.installDirectory,
      stageDir: request.stageDirectory,
      resultFile: join(request.stageRoot, ResultFileName),
      exe: request.executable,
      version: request.version,
      processId: request.processId,
      args: request.arguments
    }),
    'utf8'
  )
}

export function launchApply(request: ApplyRequest): void {
  writeApplyFiles(request)
  spawn(
    'cmd.exe',
    [
      '/c',
      'start',
      '""',
      '/b',
      'powershell.exe',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      'ApplyUpdate.ps1'
    ],
    { cwd: request.stageRoot, detached: true, stdio: 'ignore', windowsHide: true }
  ).unref()
}
