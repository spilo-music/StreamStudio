import type { CaptureProtection } from '@Renderer/Models/SettingsModel'

export interface CaptureSourceInfo {
  kind: string
  visible: boolean
}

export function shouldProtectWindow(
  mode: CaptureProtection,
  sources: readonly CaptureSourceInfo[]
): boolean {
  if (mode === 'Always') {
    return true
  }
  if (mode === 'Never') {
    return false
  }
  return sources.some((source) => source.kind === 'monitor_capture' && source.visible)
}
