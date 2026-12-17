import { expect, test } from 'bun:test'
import { defaults, nativeFilters } from '../Source/Renderer/Services/NativeFilters'

test('native channels start dry and retain independent filter values', () => {
  const mic = defaults()
  const desktop = defaults()
  for (const filter of mic) filter.enabled = true
  const gate = mic.find((entry) => entry.kind === 'noise_gate')
  if (!gate) throw new Error('Missing gate')
  gate.values.hold_time = 220
  expect(nativeFilters(mic)).toEqual({
    denoise: true,
    gate: [-30, -38, 220],
    compressor: [-18, 4, 4],
    limiter: -3
  })
  expect(nativeFilters(desktop)).toEqual({
    denoise: false,
    gate: null,
    compressor: null,
    limiter: null
  })
  expect(desktop.find((entry) => entry.kind === 'noise_gate')?.values.hold_time).toBe(150)
})
