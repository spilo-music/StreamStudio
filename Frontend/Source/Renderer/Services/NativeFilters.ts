import type { AudioFilterInfo } from '@Protocol/ProtocolTypes'
import { VoicePreset, FilterDescriptions, filterByKind, numericValue } from './AudioFilters'

export function defaults(): AudioFilterInfo[] {
  return FilterDescriptions.map(({ kind }) => ({
    kind,
    enabled: false,
    values: { ...VoicePreset[kind].values, ...(kind === 'noise_gate' ? { hold_time: 150 } : {}) }
  }))
}
export function nativeFilters(list: AudioFilterInfo[]) {
  const gate = filterByKind(list, 'noise_gate')
  const compressor = filterByKind(list, 'compressor')
  const limiter = filterByKind(list, 'limiter')
  return {
    denoise: filterByKind(list, 'noise_suppress')?.enabled ?? false,
    gate: gate?.enabled
      ? [
          numericValue(gate, 'open_threshold', -30),
          numericValue(gate, 'close_threshold', -38),
          Math.round(numericValue(gate, 'hold_time', 150))
        ]
      : null,
    compressor: compressor?.enabled
      ? [
          numericValue(compressor, 'threshold', -18),
          numericValue(compressor, 'ratio', 4),
          numericValue(compressor, 'output_gain', 4)
        ]
      : null,
    limiter: limiter?.enabled ? numericValue(limiter, 'threshold', -3) : null
  }
}
