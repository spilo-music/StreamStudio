import type { AudioFilterInfo } from '@Protocol/ProtocolTypes'

export type FilterKind = 'noise_suppress' | 'noise_gate' | 'compressor' | 'limiter'

export interface FilterSlider {
  key: string
  label: string
  unit: string
  min: number
  max: number
  step: number
}

export interface FilterDescription {
  kind: FilterKind
  title: string
  hint: string
  sliders: FilterSlider[]
}

export const FilterDescriptions: readonly FilterDescription[] = [
  {
    kind: 'noise_suppress',
    title: 'Noise suppression',
    hint: 'Removes keyboard, fan and room noise from the microphone',
    sliders: []
  },
  {
    kind: 'noise_gate',
    title: 'Noise gate',
    hint: 'Mutes the microphone when you are not talking',
    sliders: [
      { key: 'open_threshold', label: 'Opens at', unit: 'dB', min: -60, max: 0, step: 1 },
      { key: 'close_threshold', label: 'Closes at', unit: 'dB', min: -60, max: 0, step: 1 },
      { key: 'hold_time', label: 'Stays open', unit: 'ms', min: 0, max: 1000, step: 10 }
    ]
  },
  {
    kind: 'compressor',
    title: 'Compressor',
    hint: 'Evens out loud and quiet speech',
    sliders: [
      { key: 'ratio', label: 'Strength', unit: ': 1', min: 1, max: 32, step: 1 },
      { key: 'threshold', label: 'Starts at', unit: 'dB', min: -60, max: 0, step: 1 },
      { key: 'output_gain', label: 'Makeup gain', unit: 'dB', min: -32, max: 32, step: 1 }
    ]
  },
  {
    kind: 'limiter',
    title: 'Limiter',
    hint: 'Stops sudden loud sounds from clipping',
    sliders: [{ key: 'threshold', label: 'Ceiling', unit: 'dB', min: -60, max: 0, step: 1 }]
  }
]

export const VoicePreset: Record<
  FilterKind,
  { enabled: boolean; values: Record<string, number | string> }
> = {
  noise_suppress: { enabled: true, values: { method: 'rnnoise' } },
  noise_gate: { enabled: true, values: { open_threshold: -30, close_threshold: -38 } },
  compressor: { enabled: true, values: { ratio: 4, threshold: -18, output_gain: 4 } },
  limiter: { enabled: true, values: { threshold: -3 } }
}

export function isFilterKind(value: string): value is FilterKind {
  return FilterDescriptions.some((description) => description.kind === value)
}

export function filterByKind(
  filters: readonly AudioFilterInfo[],
  kind: FilterKind
): AudioFilterInfo | undefined {
  return filters.find((filter) => filter.kind === kind)
}

export function numericValue(info: AudioFilterInfo | undefined, key: string, fallback = 0): number {
  const values = info?.values
  if (typeof values === 'object' && values !== null && !Array.isArray(values)) {
    const value = (values as Record<string, unknown>)[key]
    return typeof value === 'number' ? value : fallback
  }
  return fallback
}

export function anyFilterEnabled(filters: readonly AudioFilterInfo[]): boolean {
  return filters.some((filter) => filter.enabled)
}
