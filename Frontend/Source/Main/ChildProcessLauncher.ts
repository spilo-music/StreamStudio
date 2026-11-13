import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import type { IProcessLauncher, LaunchSpecification, ManagedProcess } from './IProcessLauncher'

export class ChildProcessLauncher implements IProcessLauncher {
  public launch(specification: LaunchSpecification): ManagedProcess {
    const child = spawn(specification.executable, specification.args, {
      cwd: dirname(specification.executable),
      env: { ...process.env, ...specification.environment },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    child.stdout.on('data', (chunk: Buffer) => {
      process.stdout.write(`[backend] ${chunk.toString()}`)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(`[backend] ${chunk.toString()}`)
    })

    return {
      ...(child.pid === undefined ? {} : { pid: child.pid }),
      onExit: (listener) => {
        let notified = false
        const notify = (exitCode: number | null): void => {
          if (!notified) {
            notified = true
            listener(exitCode)
          }
        }
        child.once('exit', (exitCode) => {
          notify(exitCode)
        })
        child.once('error', () => {
          notify(null)
        })
      },
      kill: () => {
        child.kill()
      }
    }
  }
}
