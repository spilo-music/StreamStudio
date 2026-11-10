import { globalShortcut, ipcMain } from 'electron'
import { BridgeChannels } from '@Common/BridgeContract'
import type { GlobalHotkeyBinding } from '@Common/BridgeContract'
import { toAccelerator } from './Accelerator'

const MaximumBindings = 16
const Actions = new Set([
  'StartStreaming',
  'StopStreaming',
  'StartRecording',
  'StopRecording',
  'ToggleMicrophone',
  'NextScene',
  'PreviousScene'
])

function parseBindings(value: unknown): GlobalHotkeyBinding[] {
  if (!Array.isArray(value) || value.length > MaximumBindings) {
    return []
  }
  const bindings: GlobalHotkeyBinding[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      continue
    }
    const { action, accelerator } = entry as Record<string, unknown>
    if (typeof action === 'string' && Actions.has(action) && typeof accelerator === 'string') {
      bindings.push({ action, accelerator })
    }
  }
  return bindings
}

export class HotkeyBridge {
  public constructor(private readonly notify: (channel: string, payload: unknown) => void) {}

  public register(): void {
    ipcMain.handle(BridgeChannels.HotkeysSet, (_event, value: unknown) => {
      globalShortcut.unregisterAll()
      const failed: string[] = []
      for (const binding of parseBindings(value)) {
        const accelerator = toAccelerator(binding.accelerator)
        let registered = false
        if (accelerator !== null) {
          try {
            registered = globalShortcut.register(accelerator, () => {
              this.notify(BridgeChannels.HotkeysPressed, binding.action)
            })
          } catch {
            registered = false
          }
        }
        if (!registered) {
          failed.push(binding.action)
        }
      }
      return failed
    })
  }

  public dispose(): void {
    globalShortcut.unregisterAll()
  }
}
