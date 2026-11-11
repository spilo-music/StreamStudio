import { describe, expect, test } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import {
  applyRecommendation,
  describeChanges,
  recommend
} from '../Source/Renderer/Services/AutoSettings'
import type { HardwareInfo, NetworkResult } from '../Source/Common/SystemContract'
import { vendorFromId } from '../Source/Main/System/GpuVendor'
import { measureNetwork, NetworkProbeError, parseSample } from '../Source/Main/System/NetworkProbe'
import type { ProbeSocket } from '../Source/Main/System/NetworkProbe'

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

const fast: NetworkResult = { uploadMbps: 50, latencyMs: 20, jitterMs: 3, server: 'Test' }

describe('recommend', () => {
  test('caps a single Twitch destination at the platform limit', () => {
    const result = recommend(strong, fast, ['twitch'])
    expect(result.bitrateKbps).toBe(6000)
    expect(result.outputResolution).toBe('1920x1080')
    expect(result.fps).toBe(60)
    expect(result.encoderLabel).toContain('NVIDIA')
  })

  test('splits the upload between destinations', () => {
    const result = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 2, server: '' }, [
      'twitch',
      'youtube'
    ])
    expect(result.bitrateKbps).toBe(3500)
    expect(result.warnings.length).toBeGreaterThan(0)
    expect(result.fps).toBe(60)
    expect(result.outputResolution).toBe('1280x720')
  })

  test('keeps more headroom on an unsteady connection', () => {
    const steady = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 2, server: '' }, [
      'twitch'
    ])
    const shaky = recommend(strong, { uploadMbps: 10, latencyMs: 20, jitterMs: 60, server: '' }, [
      'twitch'
    ])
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
    const result = recommend(strong, { uploadMbps: 0.5, latencyMs: 40, jitterMs: 5, server: '' }, [
      'twitch'
    ])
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
      recommend(strong, { uploadMbps: 100, latencyMs: 10, jitterMs: 1, server: '' }, [
        'youtube',
        'twitch'
      ]).bitrateKbps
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

function sample(seconds: number, megabytes: number, rttMs = 20): string {
  return JSON.stringify({
    TCPInfo: {
      ElapsedTime: seconds * 1_000_000,
      BytesReceived: megabytes * 1_000_000,
      RTT: rttMs * 1000,
      MinRTT: (rttMs - 4) * 1000,
      RTTVar: 3000
    }
  })
}

class FakeSocket implements ProbeSocket {
  public binaryType = 'blob'
  public bufferedAmount = 0
  public onopen: (() => void) | null = null
  public onmessage: ((event: { data: unknown }) => void) | null = null
  public onerror: (() => void) | null = null
  public onclose: (() => void) | null = null
  public sentBytes = 0
  public closed = false

  public constructor(private readonly script: (socket: FakeSocket) => void) {
    setTimeout(() => {
      this.script(this)
    }, 0)
  }

  public send(data: Uint8Array): void {
    this.sentBytes += data.byteLength
    this.bufferedAmount += data.byteLength
  }

  public close(): void {
    this.closed = true
  }
}

const timing = { durationMs: 150, warmupMs: 1000, connectTimeoutMs: 80 }

describe('measureNetwork', () => {
  test('takes the steady upload rate the server saw, after the warm-up', async () => {
    const result = await measureNetwork({
      ...timing,
      locate: () => Promise.resolve([{ url: 'wss://a.test/ndt/v7/upload', label: 'Vienna, AT' }]),
      connect: () =>
        new FakeSocket((socket) => {
          socket.onopen?.()
          socket.onmessage?.({ data: sample(0.5, 1) })
          socket.onmessage?.({ data: sample(1, 3) })
          socket.onmessage?.({ data: sample(2, 8) })
          socket.onmessage?.({ data: sample(3, 13) })
        })
    })
    expect(result.uploadMbps).toBeCloseTo(40, 0)
    expect(result.latencyMs).toBe(16)
    expect(result.jitterMs).toBe(3)
    expect(result.server).toBe('Vienna, AT')
  })

  test('moves on to the next server when the first cannot be reached', async () => {
    const used: string[] = []
    const result = await measureNetwork({
      ...timing,
      locate: () =>
        Promise.resolve([
          { url: 'wss://dead.test', label: 'Dead' },
          { url: 'wss://live.test', label: 'Live' }
        ]),
      connect: (url) => {
        used.push(url)
        return new FakeSocket((socket) => {
          if (url.includes('dead')) {
            socket.onerror?.()
            return
          }
          socket.onopen?.()
          socket.onmessage?.({ data: sample(2, 10) })
        })
      }
    })
    expect(used).toEqual(['wss://dead.test', 'wss://live.test'])
    expect(result.server).toBe('Live')
  })

  test('fails when no server answers or the list cannot be loaded', async () => {
    const silent = await measureNetwork({
      ...timing,
      locate: () => Promise.resolve([{ url: 'wss://x.test', label: 'X' }]),
      connect: () => new FakeSocket(() => undefined)
    }).then(
      () => null,
      (error: unknown) => error
    )
    expect(silent).toBeInstanceOf(NetworkProbeError)
    const offline = await measureNetwork({
      locate: () => Promise.reject(new Error('offline'))
    }).then(
      () => null,
      (error: unknown) => error
    )
    expect(offline).toBeInstanceOf(NetworkProbeError)
  })

  test('ignores messages that are not measurements', () => {
    expect(parseSample('not json')).toBeNull()
    expect(parseSample('{"AppInfo":{"NumBytes":5}}')).toBeNull()
    expect(parseSample(sample(1, 2))?.bytes).toBe(2_000_000)
  })
})
