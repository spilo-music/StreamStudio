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
  language: string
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

export interface DestinationInfo {
  title: string
  category: string
  categoryId: string
  description: string
  privacy: YoutubePrivacy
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

export interface AudioSettings {
  sampleRate: number
  channels: string
}

export interface VideoSettings {
  baseResolution: string
  outputResolution: string
  downscaleFilter: string
  fps: number
  previewScaling: PreviewScaling
}

export interface AdvancedSettings {
  processPriority: string
  colorFormat: string
  colorSpace: string
  bindAddress: string
  dynamicBitrate: boolean
}

export interface AppSettings {
  general: GeneralSettings
  stream: StreamSettings
  output: OutputSettings
  audio: AudioSettings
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
      language: 'English',
      confirmStopStreaming: true,
      confirmExit: false,
      showTrayIcon: false,
      autoUpdates: true,
      globalHotkeys: false,
      animations: true,
      captureProtection: 'Auto'
    },
    stream: { bitrateKbps: 6000, destinations: [] },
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
    audio: {
      sampleRate: 48000,
      channels: 'Stereo'
    },
    video: {
      baseResolution: '1920x1080',
      outputResolution: '1920x1080',
      downscaleFilter: 'Bicubic',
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
      processPriority: 'Normal',
      colorFormat: 'NV12',
      colorSpace: '709',
      bindAddress: 'Default',
      dynamicBitrate: false
    }
  }
}
