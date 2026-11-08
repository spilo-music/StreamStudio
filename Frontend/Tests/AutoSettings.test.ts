import { describe, expect, test } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import {
  applyRecommendation,
  describeChanges,
  recommend
} from '../Source/Renderer/Services/AutoSettings'
import type { HardwareInfo, NetworkResult } from '../Source/Common/SystemContract'
import { vendorFromId } from '../Source/Main/System/GpuVendor'
import { measureNetwork } from '../Source/Main/System/NetworkProbe'

const strong: HardwareInfo = {
  cpuModel: 'Test CPU',
  cpuThreads: 16,
  ramGb: 32,
  gpus: [{ name: 'GPU', vendor: 'nvidia' }],
  displayWidth: 2560,
  displayHeight: 1440
}

const weak: HardwareInfo = {
  cpuModel: 'Old CPU',
  cpuThreads: 4,
  ramGb: 7.9,
  gpus: [{ name: 'iGPU', vendor: 'intel' }],
  displayWidth: 1920,
  displayHeight: 1080
}

const fast: NetworkResult = { uploadMbps: 50, latencyMs: 20, jitterMs: 3 }

describe('recommend', () => {
  test('caps a single Twitch destination at the platform limit', () => {
    const result = recommend(strong, fast, ['twitch'])
    expect(result.bitrateKbps).toBe(6000)
    expect(result.outputResolution).toBe('1920x1080')
    expect(result.fps).toBe(60)
    expect(result.encoderLabel).toContain('NVIDIA')
  })

  test('splits the upload between destinations', () => {
    const result = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 2 }, [
      'twitch',
      'youtube'
    ])
    expect(result.bitrateKbps).toBe(3500)
    expect(result.warnings.length).toBeGreaterThan(0)
    expect(result.fps).toBe(60)
    expect(result.outputResolution).toBe('1280x720')
  })

  test('keeps more headroom on an unsteady connection', () => {
    const steady = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 2 }, ['twitch'])
    const shaky = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 60 }, ['twitch'])
    expect(shaky.bitrateKbps).toBeLessThan(steady.bitrateKbps)
    expect(shaky.warnings.some((line) => line.includes('unsteady'))).toBe(true)
  })

  test('lowers the quality for a weak processor without hardware encoding', () => {
    const result = recommend(weak, fast, ['twitch'])
    expect(result.outputResolution).toBe('854x480')
    expect(result.downscaleFilter).toBe('Bilinear')
    expect(result.encoderLabel).toContain('Software')
  })

  test('never goes below the minimum bitrate and warns', () => {
    const result = recommend(strong, { uploadMbps: 0.5, latencyMs: 40, jitterMs: 5 }, ['twitch'])
    expect(result.bitrateKbps).toBe(800)
    expect(result.warnings.some((line) => line.includes('too slow'))).toBe(true)
    expect(result.outputResolution).toBe('640x360')
  })

  test('treats an 8 GB machine as having enough memory', () => {
    const result = recommend({ ...strong, ramGb: 7.9 }, fast, ['twitch'])
    expect(result.fps).toBe(60)
    expect(result.warnings.some((line) => line.includes('memory'))).toBe(false)
    expect(recommend({ ...strong, ramGb: 4 }, fast, ['twitch']).fps).toBe(30)
  })

  test('does not recommend more than a small display can show', () => {
    const small = { ...strong, displayHeight: 768, displayWidth: 1366 }
    expect(recommend(small, fast, ['twitch']).outputResolution).toBe('1280x720')
  })

  test('uses the lowest platform cap among destinations', () => {
    expect(
      recommend(strong, { uploadMbps: 100, latencyMs: 10, jitterMs: 1 }, ['youtube', 'twitch'])
        .bitrateKbps
    ).toBe(6000)
  })
})

describe('applying a recommendation', () => {
  test('writes the recommended values and reports the differences', () => {
    const settings = createDefaultSettings()
    settings.stream.bitrateKbps = 2500
    const result = recommend(strong, fast, ['twitch'])
    const rows = describeChanges(settings, result)
    expect(rows.find((row) => row.label === 'Video bitrate')?.changed).toBe(true)
    applyRecommendation(settings, result)
    expect(settings.stream.bitrateKbps).toBe(6000)
    expect(settings.video.fps).toBe(60)
    expect(describeChanges(settings, result).every((row) => !row.changed)).toBe(true)
  })
})

describe('GPU vendor ids', () => {
  test('maps known vendors', () => {
    expect(vendorFromId(0x10de)).toBe('nvidia')
    expect(vendorFromId(0x1002)).toBe('amd')
    expect(vendorFromId(0x8086)).toBe('intel')
    expect(vendorFromId(1)).toBe('other')
  })
})

describe('measureNetwork', () => {
  test('computes the sustained upload rate from completed chunks', async () => {
    let clock = 0
    const result = await measureNetwork({
      fetcher: (url) => {
        if (url.includes('__up')) {
          clock += 400
        } else {
          clock += 25
        }
        return Promise.resolve(new Response('', { status: 200 }))
      },
      now: () => clock,
      durationMs: 6000,
      warmupMs: 1200,
      streams: 1,
      chunkBytes: 1_000_000
    })
    expect(result.uploadMbps).toBeCloseTo(20, 0)
    expect(result.latencyMs).toBe(25)
    expect(result.jitterMs).toBe(0)
  })

  test('fails when the server cannot be reached', async () => {
    const failure = await measureNetwork({
      fetcher: () => Promise.reject(new Error('offline')),
      pings: 1
    }).then(
      () => null,
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(Error)
  })
})
