import type { InstallerBridge } from '@Common/InstallerContract'

declare global {
  interface Window {
    installer: InstallerBridge
  }
}
