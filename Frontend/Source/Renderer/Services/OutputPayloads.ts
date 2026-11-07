import type {
  OutputConfigureRequest,
  ScaleFilter,
  VideoConfigureRequest,
  VideoEncoder
} from '@Protocol/ProtocolTypes'
import type { AppSettings } from '@Renderer/Models/SettingsModel'

const EncoderAliases: Record<string, VideoEncoder> = {
  Auto: 'Auto',
  X264: 'X264',
  Nvenc: 'Nvenc',
  Amf: 'Amf',
  'Software (x264)': 'X264',
  'NVIDIA NVENC H.264': 'Nvenc',
  'AMD AMF H.264': 'Amf'
}

const FilterAliases: Record<string, ScaleFilter> = {
  Bilinear: 'Bilinear',
  Bicubic: 'Bicubic',
  Lanczos: 'Lanczos',
  Area: 'Area'
}

const RecordingQuantizers: Record<string, number> = {
  'High Quality': 20,
  'Indistinguishable Quality': 16
}

const RecordingFormats = ['mkv', 'mp4', 'mov', 'flv', 'ts']
const DefaultFolder = 'StreamStudio'
const DefaultResolution = { width: 1920, height: 1080 }

export function toVideoEncoder(value: string): VideoEncoder {
  return EncoderAliases[value] ?? 'Auto'
}

export function parseResolution(value: string): { width: number; height: number } {
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(value)
  if (match === null) {
    return DefaultResolution
  }
  return { width: Number(match[1]), height: Number(match[2]) }
}

export function buildOutputConfigure(settings: AppSettings): OutputConfigureRequest {
  const { output, stream } = settings
  const format = RecordingFormats.includes(output.recordingFormat) ? output.recordingFormat : 'mkv'
  return {
    encoder: toVideoEncoder(output.encoder),
    audioBitrateKbps: output.audioBitrateKbps,
    keyframeSeconds: output.keyframeIntervalSeconds,
    recordingFormat: format,
    recordingBitrateKbps: stream.bitrateKbps,
    recordingQp: RecordingQuantizers[output.recordingQuality] ?? 20,
    reconnectEnabled: output.reconnect,
    reconnectDelaySeconds: output.reconnectDelaySeconds,
    reconnectMaxAttempts: output.reconnectMaxRetries
  }
}

export function buildVideoConfigure(settings: AppSettings): VideoConfigureRequest {
  const { video } = settings
  const base = parseResolution(video.baseResolution)
  const output = parseResolution(video.outputResolution)
  return {
    baseWidth: base.width,
    baseHeight: base.height,
    outputWidth: output.width,
    outputHeight: output.height,
    fps: video.fps,
    downscaleFilter: FilterAliases[video.downscaleFilter] ?? 'Bicubic'
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function buildRecordingPath(settings: AppSettings, now: Date): string {
  const { output } = settings
  const format = RecordingFormats.includes(output.recordingFormat) ? output.recordingFormat : 'mkv'
  let folder = output.recordingPath.trim().replaceAll('\\', '/')
  if (/\.[a-z0-9]{2,4}$/i.test(folder)) {
    folder = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : ''
  }
  folder = folder.replace(/\/+$/, '')
  if (folder === '') {
    folder = DefaultFolder
  }
  const stamp = `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
  return `${folder}/${stamp}.${format}`
}
