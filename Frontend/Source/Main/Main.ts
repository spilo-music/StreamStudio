import { app } from 'electron'
import { DesktopApplication } from './DesktopApplication'

new DesktopApplication().run().catch((error: unknown) => {
  console.error(error)
  app.exit(1)
})
