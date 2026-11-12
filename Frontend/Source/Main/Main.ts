import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, dialog } from 'electron'
import { DesktopApplication } from './DesktopApplication'
import { mt } from './MainI18n'

async function start(): Promise<void> {
  if (app.isPackaged && process.argv.includes('--uninstall')) {
    const profile = join(app.getPath('temp'), 'StreamStudio-Uninstall')
    app.setPath('userData', profile)
    app.setPath('sessionData', profile)
    const entry = join(process.resourcesPath, 'Uninstaller', 'Main', 'Main.js')
    await import(pathToFileURL(entry).href)
    return
  }
  await new DesktopApplication().run()
}

process.on('unhandledRejection', (reason: unknown) => {
  console.error('Unhandled rejection', reason)
})

start().catch((error: unknown) => {
  console.error(error)
  const detail = error instanceof Error ? error.message : String(error)
  dialog.showErrorBox(mt('StreamStudio could not start'), detail)
  app.exit(1)
})
