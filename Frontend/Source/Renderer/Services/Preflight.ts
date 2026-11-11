import type { LiveStatus } from '@Common/AccountContract'
import type { DestinationConfig, DestinationKind } from '@Renderer/Models/SettingsModel'
import { validateDestination } from './Destinations'

export type PreflightSeverity = 'error' | 'warning'

export interface PreflightIssue {
  id: string
  severity: PreflightSeverity
  title: string
  detail: string
}

export interface PreflightInput {
  engineConnected: boolean
  networkOnline: boolean
  streaming: boolean
  destinations: readonly DestinationConfig[]
  isLinked: (kind: DestinationKind) => boolean
  visibleSources: number
  microphoneMuted: boolean | null
  desktopMuted: boolean | null
  bitrateKbps: number
}

const TwitchRecommendedMaximumKbps = 8000

function sameTarget(left: DestinationConfig, right: DestinationConfig, linked: boolean): boolean {
  if (linked && left.kind === right.kind) {
    return true
  }
  const leftKey = left.key.trim()
  return leftKey !== '' && left.url.trim() === right.url.trim() && leftKey === right.key.trim()
}

export function localChecks(input: PreflightInput): PreflightIssue[] {
  const issues: PreflightIssue[] = []
  if (!input.engineConnected) {
    issues.push({
      id: 'engine',
      severity: 'error',
      title: 'The streaming engine is not connected',
      detail: 'Wait until the status in the top left says Connected, then try again.'
    })
  }
  if (!input.networkOnline) {
    issues.push({
      id: 'network',
      severity: 'error',
      title: 'There is no internet connection',
      detail: 'Check your network cable or Wi-Fi.'
    })
  }
  if (input.streaming) {
    issues.push({
      id: 'streaming',
      severity: 'error',
      title: 'You are already live',
      detail: 'Stop the current stream before starting a new one.'
    })
  }
  if (input.destinations.length === 0) {
    issues.push({
      id: 'destinations',
      severity: 'error',
      title: 'No destination is switched on',
      detail: 'Turn on at least one destination, or add one in Settings, Stream.'
    })
  }
  for (const destination of input.destinations) {
    const problem = validateDestination(destination, input.isLinked(destination.kind))
    if (problem !== null) {
      issues.push({
        id: `destination-${destination.id}`,
        severity: 'error',
        title: `${destination.name}: ${problem}`,
        detail: 'Connect the account, or fill in the server and stream key.'
      })
    }
  }
  for (let index = 0; index < input.destinations.length; index += 1) {
    for (let other = index + 1; other < input.destinations.length; other += 1) {
      const left = input.destinations[index]
      const right = input.destinations[other]
      if (
        left !== undefined &&
        right !== undefined &&
        sameTarget(left, right, input.isLinked(left.kind) && input.isLinked(right.kind))
      ) {
        issues.push({
          id: `duplicate-${left.id}-${right.id}`,
          severity: 'error',
          title: `${left.name} and ${right.name} stream to the same place`,
          detail: 'Switch one of them off. Two streams to one channel cause constant disconnects.'
        })
      }
    }
  }
  if (
    input.bitrateKbps > TwitchRecommendedMaximumKbps &&
    input.destinations.some((destination) => destination.kind === 'twitch')
  ) {
    issues.push({
      id: 'bitrate',
      severity: 'warning',
      title: 'The bitrate is above what Twitch recommends',
      detail: `Twitch advises at most ${String(TwitchRecommendedMaximumKbps)} kb/s. A higher value can be dropped or refused.`
    })
  }
  if (input.visibleSources === 0) {
    issues.push({
      id: 'empty-scene',
      severity: 'warning',
      title: 'The current scene shows nothing',
      detail: 'Viewers will see a black screen. Add a source or switch to another scene.'
    })
  }
  if (input.microphoneMuted === true && input.desktopMuted === true) {
    issues.push({
      id: 'silent',
      severity: 'warning',
      title: 'All sound is muted',
      detail: 'Neither the microphone nor the desktop audio will be heard.'
    })
  } else if (input.microphoneMuted === true) {
    issues.push({
      id: 'microphone',
      severity: 'warning',
      title: 'Your microphone is muted',
      detail: 'Viewers will not hear you until you unmute it in the audio mixer.'
    })
  }
  return issues
}

export function liveIssue(
  destination: DestinationConfig,
  status: LiveStatus
): PreflightIssue | null {
  if (!status.live) {
    return null
  }
  return {
    id: `live-${destination.id}`,
    severity: 'warning',
    title: `${destination.name} says the channel is already live`,
    detail:
      status.detail === ''
        ? 'Starting again can disconnect the running stream and cause reconnect loops. If an earlier stream ended a moment ago, the platform may need a minute to notice.'
        : `“${status.detail}” is running. Starting again can disconnect it and cause reconnect loops. If it ended a moment ago, the platform may need a minute to notice.`
  }
}

export function blocking(issues: readonly PreflightIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error')
}
