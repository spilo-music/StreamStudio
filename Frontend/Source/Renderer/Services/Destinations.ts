import type { StreamPreparation } from '@Common/AccountContract'
import type { StreamProtocol, StreamStartMultiRequest } from '@Protocol/ProtocolTypes'
import type {
  AppSettings,
  DestinationConfig,
  DestinationInfo,
  DestinationKind
} from '@Renderer/Models/SettingsModel'
import { t } from './I18n'

export type InfoField = 'title' | 'category' | 'description' | 'privacy' | 'latency'

interface Preset {
  label: string
  url: string
  protocol: StreamProtocol
  fields: readonly InfoField[]
  keyRequired: boolean
}

export const DestinationPresets: Record<DestinationKind, Preset> = {
  twitch: {
    label: 'Twitch',
    url: 'rtmp://live.twitch.tv/app',
    protocol: 'Rtmp',
    fields: ['title', 'category'],
    keyRequired: true
  },
  youtube: {
    label: 'YouTube',
    url: 'rtmp://a.rtmp.youtube.com/live2',
    protocol: 'Rtmp',
    fields: ['title', 'description', 'privacy', 'latency'],
    keyRequired: true
  },
  tiktok: {
    label: 'TikTok',
    url: 'rtmp://push.tiktokcdn.com/game',
    protocol: 'Rtmp',
    fields: [],
    keyRequired: true
  },
  kick: {
    label: 'Kick',
    url: 'rtmps://fa723fc1b171.global-contribute.live-video.net/app',
    protocol: 'Rtmp',
    fields: ['title', 'category'],
    keyRequired: true
  },
  custom: { label: 'Custom', url: '', protocol: 'Rtmp', fields: [], keyRequired: false }
}

export const DestinationKinds = Object.keys(DestinationPresets) as DestinationKind[]

export function emptyInfo(): DestinationInfo {
  return {
    title: '',
    category: '',
    categoryId: '',
    description: '',
    privacy: 'public',
    latency: 'low'
  }
}

export function createDestination(
  kind: DestinationKind,
  existing: readonly DestinationConfig[]
): DestinationConfig {
  const preset = DestinationPresets[kind]
  let number = existing.filter((item) => item.kind === kind).length + 1
  const taken = new Set(existing.map((item) => item.id))
  while (taken.has(`${kind}-${String(number)}`)) {
    number += 1
  }
  const sameKind = existing.some((item) => item.kind === kind)
  return {
    id: `${kind}-${String(number)}`,
    kind,
    name: sameKind ? `${preset.label} ${String(number)}` : preset.label,
    enabled: true,
    protocol: preset.protocol,
    url: preset.url,
    key: '',
    info: emptyInfo()
  }
}

export function migrateLegacyStream(
  legacy: { url?: string; protocol?: StreamProtocol } | undefined
): DestinationConfig[] {
  const url = legacy?.url?.trim() ?? ''
  if (url === '' || url === 'rtmp://localhost/live') {
    return []
  }
  const destination = createDestination('custom', [])
  destination.name = 'Custom'
  destination.url = url
  destination.protocol = legacy?.protocol ?? 'Rtmp'
  return [destination]
}

export function infoFields(kind: DestinationKind): readonly InfoField[] {
  return DestinationPresets[kind].fields
}

export function validateUrl(destination: DestinationConfig): string | null {
  const url = destination.url.trim()
  if (url === '') {
    return t('The server address is missing')
  }
  const schemes = destination.protocol === 'Srt' ? ['srt://'] : ['rtmp://', 'rtmps://']
  if (!schemes.some((scheme) => url.toLowerCase().startsWith(scheme))) {
    return t('The server address must start with {schemes}', { schemes: schemes.join(' / ') })
  }
  return null
}

export function validateDestination(destination: DestinationConfig, linked = false): string | null {
  if (linked) {
    return null
  }
  const urlProblem = validateUrl(destination)
  if (urlProblem !== null) {
    return urlProblem
  }
  if (DestinationPresets[destination.kind].keyRequired && destination.key.trim() === '') {
    return t('The stream key is missing')
  }
  return null
}

export function enabledDestinations(settings: AppSettings): DestinationConfig[] {
  return settings.stream.destinations.filter((destination) => destination.enabled)
}

export function buildStartPayload(
  settings: AppSettings,
  prepared: ReadonlyMap<string, StreamPreparation> = new Map()
): StreamStartMultiRequest {
  return {
    bitrateKbps: settings.stream.bitrateKbps,
    destinations: enabledDestinations(settings).map((destination) => {
      const override = prepared.get(destination.id)
      return {
        id: destination.id,
        protocol: destination.protocol,
        url: (override?.url ?? destination.url).trim(),
        key: (override?.key ?? destination.key).trim()
      }
    })
  }
}
