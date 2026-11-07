import type { DesktopBridge } from '@Common/BridgeContract'

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}
