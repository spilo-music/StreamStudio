import { describe, expect, test } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import {
  buildOutputConfigure,
  buildRecordingPath,
  buildVideoConfigure,
  parseResolution,
  toVideoEncoder
} from '../Source/Renderer/Services/OutputPayloads'

describe('OutputPayloads', () => {
  test('maps encoder names including the legacy labels', () => {
    expect(toVideoEncoder('Auto')).toBe('Auto')
    expect(toVideoEncoder('Software (x264)')).toBe('X264')
    expect(toVideoEncoder('NVIDIA NVENC H.264')).toBe('Nvenc')
    expect(toVideoEncoder('AMD AMF H.264')).toBe('Amf')
    expect(toVideoEncoder('Intel QuickSync H.264')).toBe('Auto')
  })

  test('parses resolutions and falls back to full hd', () => {
    expect(parseResolution('2560x1440')).toEqual({ width: 2560, height: 1440 })
    expect(parseResolution('nonsense')).toEqual({ width: 1920, height: 1080 })
  })

  test('builds the video request', () => {
    const settings = createDefaultSettings()
    settings.video.baseResolution = '2560x1440'
    settings.video.outputResolution = '1280x720'
    settings.video.fps = 30
    settings.video.downscaleFilter = 'Lanczos'
    expect(buildVideoConfigure(settings)).toEqual({
      baseWidth: 2560,
      baseHeight: 1440,
      outputWidth: 1280,
      outputHeight: 720,
      fps: 30,
      downscaleFilter: 'Lanczos'
    })
  })

  test('derives the recording quality from the preset', () => {
    const settings = createDefaultSettings()
    settings.stream.bitrateKbps = 4500
    expect(buildOutputConfigure(settings).recordingBitrateKbps).toBe(4500)
    settings.output.recordingQuality = 'Same as stream'
    expect(buildOutputConfigure(settings).recordingQp).toBe(20)
    settings.output.recordingQuality = 'High Quality'
    expect(buildOutputConfigure(settings).recordingQp).toBe(20)
    settings.output.recordingQuality = 'Indistinguishable Quality'
    expect(buildOutputConfigure(settings).recordingQp).toBe(16)
  })

  test('passes reconnect and encoder settings through', () => {
    const settings = createDefaultSettings()
    settings.output.encoder = 'AMD AMF H.264'
    settings.output.reconnect = false
    settings.output.keyframeIntervalSeconds = 1
    const request = buildOutputConfigure(settings)
    expect(request.encoder).toBe('Amf')
    expect(request.reconnectEnabled).toBe(false)
    expect(request.keyframeSeconds).toBe(1)
    expect(request.recordingFormat).toBe('mkv')
  })

  test('builds a timestamped recording path inside the chosen folder', () => {
    const settings = createDefaultSettings()
    settings.output.recordingPath = 'D:\\Clips\\'
    settings.output.recordingFormat = 'mp4'
    const path = buildRecordingPath(settings, new Date(2026, 10, 7, 9, 5, 3))
    expect(path).toBe('D:/Clips/2026-11-07 09-05-03.mp4')
  })

  test('treats a legacy file path as its folder and defaults the folder', () => {
    const settings = createDefaultSettings()
    settings.output.recordingPath = 'Recording.mkv'
    expect(buildRecordingPath(settings, new Date(2026, 0, 2, 3, 4, 5))).toBe(
      'StreamStudio/2026-01-02 03-04-05.mkv'
    )
    settings.output.recordingPath = 'C:/Videos/Old/Recording.mkv'
    expect(buildRecordingPath(settings, new Date(2026, 0, 2, 3, 4, 5))).toBe(
      'C:/Videos/Old/2026-01-02 03-04-05.mkv'
    )
  })
})
