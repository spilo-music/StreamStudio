import type { ProcessPriority } from '@Common/AppPreferences'
import { DefaultLanguage } from '@Common/I18n'
import type { LanguageCode } from '@Common/I18n'
import type { StreamProtocol } from '@Protocol/ProtocolTypes'

export type PreviewScaling = 'Fit' | 'Fill'

export type CaptureProtection = 'Auto' | 'Always' | 'Never'

export type HotkeyAction =
  | 'StartStreaming'
  | 'StopStreaming'
  | 'StartRecording'
  | 'StopRecording'
  | 'ToggleMicrophone'
  | 'NextScene'
  | 'PreviousScene'

export interface GeneralSettings {
  language: LanguageCode
  confirmStopStreaming: boolean
  confirmExit: boolean
  showTrayIcon: boolean
  autoUpdates: boolean
  globalHotkeys: boolean
  animations: boolean
  captureProtection: CaptureProtection
}

export type DestinationKind = 'twitch' | 'youtube' | 'kick' | 'custom'

export type YoutubePrivacy = 'public' | 'unlisted' | 'private'

export type YoutubeLatency = 'normal' | 'low' | 'ultraLow'

export interface DestinationInfo {
  title: string
  category: string
  categoryId: string
  description: string
  privacy: YoutubePrivacy
  latency: YoutubeLatency
}

export interface DestinationConfig {
  id: string
  kind: DestinationKind
  name: string
  enabled: boolean
  protocol: StreamProtocol
  url: string
  key: string
  info: DestinationInfo
}

export interface StreamSettings {
  dynamicBitrate?: boolean
  bitrateKbps: number
  destinations: DestinationConfig[]
}

export interface OutputSettings {
  encoder: string
  audioBitrateKbps: number
  keyframeIntervalSeconds: number
  recordingPath: string
  recordingFormat: string
  recordingQuality: string
  reconnect: boolean
  reconnectDelaySeconds: number
  reconnectMaxRetries: number
}

export interface VideoSettings {
  baseResolution: string
  outputResolution: string
  recordingResolution: string
  downscaleFilter: string
  fps: number
  previewScaling: PreviewScaling
}

export interface AdvancedSettings {
  processPriority: ProcessPriority
}

export interface AppSettings {
  general: GeneralSettings
  stream: StreamSettings
  output: OutputSettings
  video: VideoSettings
  hotkeys: Record<HotkeyAction, string>
  advanced: AdvancedSettings
}

export const HotkeyLabels: Record<HotkeyAction, string> = {
  StartStreaming: 'Start Streaming',
  StopStreaming: 'Stop Streaming',
  StartRecording: 'Start Recording',
  StopRecording: 'Stop Recording',
  ToggleMicrophone: 'Mute or unmute the microphone',
  NextScene: 'Next scene',
  PreviousScene: 'Previous scene'
}

export function createDefaultSettings(): AppSettings {
  return {
    general: {
      confirmStopStreaming: true,
      confirmExit: false,
      showTrayIcon: false,
      autoUpdates: true,
      globalHotkeys: false,
      animations: true,
      captureProtection: 'Auto',
      language: DefaultLanguage
    },
    stream: { dynamicBitrate: true, bitrateKbps: 6000, destinations: [] },
    output: {
      encoder: 'Auto',
      audioBitrateKbps: 160,
      keyframeIntervalSeconds: 2,
      recordingPath: 'StreamStudio',
      recordingFormat: 'mkv',
      recordingQuality: 'High Quality',
      reconnect: true,
      reconnectDelaySeconds: 2,
      reconnectMaxRetries: 25
    },
    video: {
      baseResolution: '1920x1080',
      outputResolution: '1920x1080',
      recordingResolution: '',
      downscaleFilter: 'Standard',
      fps: 60,
      previewScaling: 'Fit'
    },
    hotkeys: {
      StartStreaming: '',
      StopStreaming: '',
      StartRecording: '',
      StopRecording: '',
      ToggleMicrophone: '',
      NextScene: '',
      PreviousScene: ''
    },
    advanced: {
      processPriority: 'Normal'
    }
  }
}
