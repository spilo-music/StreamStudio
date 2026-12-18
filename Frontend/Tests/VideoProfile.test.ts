import { test, expect } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import { videoProfile } from '../Source/Renderer/Services/VideoProfile'

const defaults = createDefaultSettings().video
test('custom profile preserves dimensions, rate and downsampling', () => {
  expect(videoProfile(defaults)).toEqual({ width: 1920, height: 1080, fps: 60, quality: false })
  expect(
    videoProfile({
      ...defaults,
      outputResolution: '960 × 540',
      fps: 25,
      downscaleFilter: 'High quality'
    })
  ).toEqual({ width: 960, height: 540, fps: 25, quality: true })
})
test('invalid profiles never reach the native encoder', () => {
  for (const fps of [0, 29.98, 121, NaN]) expect(videoProfile({ ...defaults, fps })).toBeNull()
  for (const outputResolution of ['320x179', '3842x2160', '1279x720', '640x360px', ''])
    expect(videoProfile({ ...defaults, outputResolution })).toBeNull()
})

test('fractional presets keep the recording override independent', () => {
  for (const fps of [23.976, 29.97, 59.94]) {
    const p = videoProfile({ ...defaults, recordingResolution: '3840x2160', fps })
    expect(p?.recording).toEqual([3840, 2160])
    expect(p?.width).toBe(1920)
    expect(p?.fps).toBe(fps)
  }
  expect(
    videoProfile({ ...defaults, recordingResolution: '1920 × 1080' })?.recording
  ).toBeUndefined()
  expect(videoProfile({ ...defaults, recordingResolution: '1279x720' })).toBeNull()
})
