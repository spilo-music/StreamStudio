import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { DesktopApplication } from './DesktopApplication'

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

start().catch((error: unknown) => {
  console.error(error)
  app.exit(1)
})
