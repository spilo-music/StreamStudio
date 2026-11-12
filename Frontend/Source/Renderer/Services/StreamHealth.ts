import type { StatsSnapshot } from '@Protocol/ProtocolTypes'
import { t } from './I18n'

export type HealthLevel = 'waiting' | 'excellent' | 'good' | 'poor' | 'bad'

export interface HealthSample {
  time: number
  totalFrames: number
  laggedFrames: number
  networkDroppedFrames: number
  congestion: number
  bitrateKbps: number
  fps: number
  cpu: number
}

export interface HealthTargets {
  bitrateKbps: number
  fps: number
}

export interface HealthReport {
  level: HealthLevel
  label: string
  networkDropPercent: number
  lagPercent: number
  tips: string[]
}

export const MaximumHistory = 120
const WindowSamples = 10
const MinimumWindow = 3

export function sampleFrom(stats: StatsSnapshot, time: number): HealthSample {
  return {
    time,
    totalFrames: stats.totalFrames,
    laggedFrames: stats.laggedFrames,
    networkDroppedFrames: stats.networkDroppedFrames,
    congestion: stats.congestion,
    bitrateKbps: stats.bitrateKbps,
    fps: stats.fps,
    cpu: stats.cpuUsagePercent
  }
}

export function appendSample(
  history: readonly HealthSample[],
  sample: HealthSample
): HealthSample[] {
  const last = history[history.length - 1]
  const restarted = last !== undefined && sample.totalFrames < last.totalFrames
  const base = restarted ? [] : history
  return [...base, sample].slice(-MaximumHistory)
}

function share(change: number, frames: number): number {
  return frames > 0 ? (Math.max(0, change) / frames) * 100 : 0
}

export function assessHealth(
  history: readonly HealthSample[],
  targets: HealthTargets
): HealthReport {
  const recent = history.slice(-WindowSamples)
  const first = recent[0]
  const last = recent[recent.length - 1]
  if (first === undefined || last === undefined || recent.length < MinimumWindow) {
    return {
      level: 'waiting',
      label: t('Measuring'),
      networkDropPercent: 0,
      lagPercent: 0,
      tips: []
    }
  }
  const frames = last.totalFrames - first.totalFrames
  const networkDropPercent = share(last.networkDroppedFrames - first.networkDroppedFrames, frames)
  const lagPercent = share(last.laggedFrames - first.laggedFrames, frames)
  const congestion = Math.max(...recent.map((sample) => sample.congestion))
  const averageBitrate = recent.reduce((sum, sample) => sum + sample.bitrateKbps, 0) / recent.length
  const bitrateRatio = targets.bitrateKbps > 0 ? averageBitrate / targets.bitrateKbps : 1
  const fpsRatio = targets.fps > 0 ? last.fps / targets.fps : 1
  const tips: string[] = []
  let level: HealthLevel = 'excellent'
  const raise = (next: HealthLevel): void => {
    const order: HealthLevel[] = ['excellent', 'good', 'poor', 'bad']
    if (order.indexOf(next) > order.indexOf(level)) {
      level = next
    }
  }

  if (networkDropPercent >= 5 || congestion >= 0.6) {
    raise('bad')
  } else if (networkDropPercent >= 1 || congestion >= 0.2) {
    raise('poor')
  } else if (networkDropPercent > 0.1 || congestion > 0.05) {
    raise('good')
  }
  if (networkDropPercent >= 1 || congestion >= 0.2) {
    tips.push(
      t(
        'The connection to the platform is struggling. Lower the stream bitrate or use a cable instead of Wi-Fi.'
      )
    )
  }

  if (lagPercent >= 5 || fpsRatio < 0.7) {
    raise('bad')
  } else if (lagPercent >= 1 || fpsRatio < 0.9) {
    raise('poor')
  } else if (lagPercent > 0.1) {
    raise('good')
  }
  if (lagPercent >= 1 || fpsRatio < 0.9) {
    tips.push(
      t(
        'The computer cannot keep up. Lower the resolution or frame rate, close other programs or pick a hardware encoder.'
      )
    )
  }

  if (bitrateRatio < 0.6 && networkDropPercent < 1) {
    raise('poor')
    tips.push(t('The sent bitrate is well below the target, so the line may be too slow.'))
  }
  if (last.cpu >= 95) {
    raise('poor')
    tips.push(t('The processor is almost fully used.'))
  }

  const labels: Record<HealthLevel, string> = {
    waiting: 'Measuring',
    excellent: 'Excellent',
    good: 'Good',
    poor: 'Unstable',
    bad: 'Bad'
  }
  return { level, label: t(labels[level]), networkDropPercent, lagPercent, tips }
}

export function sparklinePoints(values: readonly number[], width: number, height: number): string {
  if (values.length < 2) {
    return ''
  }
  const maximum = Math.max(...values, 1)
  const step = width / (values.length - 1)
  return values
    .map((value, index) => {
      const x = (index * step).toFixed(1)
      const y = (height - (value / maximum) * height).toFixed(1)
      return `${x},${y}`
    })
    .join(' ')
}
