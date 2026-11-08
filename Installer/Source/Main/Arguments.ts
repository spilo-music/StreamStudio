import type { InstallerMode } from '@Common/InstallerContract'

export interface InstallerArguments {
  mode: InstallerMode
  silent: boolean
  dir: string
  desktopShortcut: boolean
  startMenuShortcut: boolean
  launchAfter: boolean
  removeUserData: boolean
  logFile: string
}

function valueOf(argv: readonly string[], name: string): string {
  const prefix = `--${name}=`
  const found = argv.find((item) => item.startsWith(prefix))
  return found === undefined ? '' : found.slice(prefix.length)
}

export function parseArguments(argv: readonly string[]): InstallerArguments {
  return {
    mode: argv.includes('--uninstall') ? 'uninstall' : 'install',
    silent: argv.includes('--silent'),
    dir: valueOf(argv, 'dir'),
    desktopShortcut: !argv.includes('--no-desktop-shortcut'),
    startMenuShortcut: !argv.includes('--no-start-menu'),
    launchAfter: !argv.includes('--no-launch'),
    removeUserData: argv.includes('--remove-data'),
    logFile: valueOf(argv, 'log')
  }
}
