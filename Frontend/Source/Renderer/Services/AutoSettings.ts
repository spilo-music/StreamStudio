import type { HardwareInfo, NetworkResult } from '@Common/SystemContract'
import type { AppSettings, DestinationKind } from '@Renderer/Models/SettingsModel'
import { t } from './I18n'

export interface Recommendation {
  encoder: string
  encoderLabel: string
  bitrateKbps: number
  audioBitrateKbps: number
  keyframeIntervalSeconds: number
  outputResolution: string
  fps: number
  downscaleFilter: string
  notes: string[]
  warnings: string[]
}

export interface ChangeRow {
  label: string
  current: string
  next: string
  changed: boolean
}

interface Tier {
  resolution: string
  fps: number
}

const Tiers: readonly Tier[] = [
  { resolution: '1920x1080', fps: 60 },
  { resolution: '1920x1080', fps: 30 },
  { resolution: '1280x720', fps: 60 },
  { resolution: '1280x720', fps: 30 },
  { resolution: '854x480', fps: 30 },
  { resolution: '640x360', fps: 30 }
]

const PlatformCaps: Record<DestinationKind, number> = {
  twitch: 6000,
  youtube: 9000,
  tiktok: 6000,
  kick: 8000,
  custom: 10000
}

const MinimumBitrate = 800
const LastTier = Tiers.length - 1

function usableShare(network: NetworkResult): number {
  if (network.jitterMs > 50 || network.latencyMs > 250) {
    return 0.5
  }
  if (network.jitterMs > 20 || network.latencyMs > 120) {
    return 0.6
  }
  return 0.7
}

function bitrateTier(bitrateKbps: number): number {
  if (bitrateKbps >= 6000) {
    return 0
  }
  if (bitrateKbps >= 4500) {
    return 1
  }
  if (bitrateKbps >= 3500) {
    return 2
  }
  if (bitrateKbps >= 2200) {
    return 3
  }
  return bitrateKbps >= 1200 ? 4 : 5
}

function softwareTier(threads: number): number {
  if (threads >= 16) {
    return 0
  }
  if (threads >= 12) {
    return 1
  }
  if (threads >= 8) {
    return 2
  }
  if (threads >= 6) {
    return 3
  }
  return threads >= 4 ? 4 : 5
}

function hasHardwareEncoder(hardware: HardwareInfo): boolean {
  return hardware.gpus.some((gpu) => gpu.vendor === 'nvidia' || gpu.vendor === 'amd')
}

function hardwareTier(hardware: HardwareInfo): number {
  let tier = hasHardwareEncoder(hardware) ? 0 : softwareTier(hardware.cpuThreads)
  if (hardware.ramGb < 7) {
    tier += 1
  }
  if (hardware.displayHeight > 0 && hardware.displayHeight < 1000) {
    tier = Math.max(tier, 2)
  }
  return Math.min(tier, LastTier)
}

function encoderLabel(hardware: HardwareInfo): string {
  if (hasHardwareEncoder(hardware)) {
    const vendor = hardware.gpus.find((gpu) => gpu.vendor === 'nvidia') ? 'NVIDIA NVENC' : 'AMD AMF'
    return t('{vendor} (hardware, falls back to software automatically)', { vendor })
  }
  return t('Software x264 (no supported hardware encoder found)')
}

export function recommend(
  hardware: HardwareInfo,
  network: NetworkResult,
  destinations: readonly DestinationKind[]
): Recommendation {
  const count = Math.max(destinations.length, 1)
  const cap =
    destinations.length === 0
      ? PlatformCaps.twitch
      : Math.min(...destinations.map((kind) => PlatformCaps[kind]))
  const share = usableShare(network)
  const perDestination = (network.uploadMbps * 1000 * share) / count
  const raw = Math.min(perDestination, cap)
  const bitrateKbps = Math.max(MinimumBitrate, Math.floor(raw / 100) * 100)
  const tier = Math.max(bitrateTier(bitrateKbps), hardwareTier(hardware))
  const chosen = Tiers[tier] ?? Tiers[LastTier] ?? { resolution: '1280x720', fps: 30 }
  const powerful = hasHardwareEncoder(hardware) || hardware.cpuThreads >= 8
  const notes = [
    t(
      count === 1
        ? 'Upload {mbps} Mbps, keeping {headroom}% as headroom, used by 1 destination.'
        : 'Upload {mbps} Mbps, keeping {headroom}% as headroom, shared by {count} destinations.',
      {
        mbps: network.uploadMbps.toFixed(1),
        headroom: Math.round(share * 100),
        count
      }
    ),
    t('The platform limit for your destinations is {cap} kbps.', { cap }),
    t('{cpu}, {threads} threads, {ram} GB RAM.', {
      cpu: hardware.cpuModel,
      threads: hardware.cpuThreads,
      ram: hardware.ramGb
    })
  ]
  const warnings: string[] = []
  if (perDestination < MinimumBitrate) {
    warnings.push(
      t(
        'Your upload is too slow for this many destinations. Turn one off or expect dropped frames.'
      )
    )
  }
  if (count > 1 && perDestination < cap) {
    warnings.push(
      t('Streaming to several platforms splits your upload, so the bitrate is lowered.')
    )
  }
  if (network.jitterMs > 20 || network.latencyMs > 120) {
    warnings.push(t('Your connection is unsteady, so extra headroom was kept for stability.'))
  }
  if (hardware.ramGb < 7) {
    warnings.push(t('Less than 8 GB of usable memory, so the quality was lowered.'))
  }
  return {
    encoder: 'Auto',
    encoderLabel: encoderLabel(hardware),
    bitrateKbps,
    audioBitrateKbps: bitrateKbps < 2500 ? 128 : 160,
    keyframeIntervalSeconds: 2,
    outputResolution: chosen.resolution,
    fps: chosen.fps,
    downscaleFilter: powerful ? 'Bicubic' : 'Bilinear',
    notes,
    warnings
  }
}

export function applyRecommendation(target: AppSettings, recommendation: Recommendation): void {
  target.output.encoder = recommendation.encoder
  target.output.audioBitrateKbps = recommendation.audioBitrateKbps
  target.output.keyframeIntervalSeconds = recommendation.keyframeIntervalSeconds
  target.output.reconnect = true
  target.stream.bitrateKbps = recommendation.bitrateKbps
  target.video.outputResolution = recommendation.outputResolution
  target.video.fps = recommendation.fps
  target.video.downscaleFilter = recommendation.downscaleFilter
}

export function describeChanges(
  settings: AppSettings,
  recommendation: Recommendation
): ChangeRow[] {
  const rows: [string, string, string][] = [
    [
      t('Video bitrate'),
      `${String(settings.stream.bitrateKbps)} kbps`,
      `${String(recommendation.bitrateKbps)} kbps`
    ],
    [t('Output resolution'), settings.video.outputResolution, recommendation.outputResolution],
    [t('Frame rate'), `${String(settings.video.fps)} fps`, `${String(recommendation.fps)} fps`],
    [t('Encoder'), settings.output.encoder, recommendation.encoder],
    [
      t('Audio bitrate'),
      `${String(settings.output.audioBitrateKbps)} kbps`,
      `${String(recommendation.audioBitrateKbps)} kbps`
    ],
    [
      t('Keyframe interval'),
      `${String(settings.output.keyframeIntervalSeconds)} s`,
      `${String(recommendation.keyframeIntervalSeconds)} s`
    ],
    [t('Downscale filter'), settings.video.downscaleFilter, recommendation.downscaleFilter]
  ]
  return rows.map(([label, current, next]) => ({ label, current, next, changed: current !== next }))
}
