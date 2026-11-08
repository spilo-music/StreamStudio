import { describe, expect, test } from 'bun:test'
import { shouldProtectWindow } from '../Source/Renderer/Services/CaptureProtectionPolicy'

describe('shouldProtectWindow', () => {
  const display = { kind: 'monitor_capture', visible: true }

  test('automatic mode protects only while a display capture is visible', () => {
    expect(shouldProtectWindow('Auto', [])).toBe(false)
    expect(shouldProtectWindow('Auto', [{ kind: 'image_source', visible: true }])).toBe(false)
    expect(shouldProtectWindow('Auto', [{ kind: 'monitor_capture', visible: false }])).toBe(false)
    expect(shouldProtectWindow('Auto', [display])).toBe(true)
  })

  test('always and never ignore the sources', () => {
    expect(shouldProtectWindow('Always', [])).toBe(true)
    expect(shouldProtectWindow('Never', [display])).toBe(false)
  })
})
