import type { NetworkProgress, NetworkResult } from '@Common/SystemContract'

export type ProbeFetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface NetworkProbeOptions {
  fetcher: ProbeFetcher
  now?: () => number
  signal?: AbortSignal
  onProgress?: (progress: NetworkProgress) => void
  baseUrl?: string
  durationMs?: number
  warmupMs?: number
  streams?: number
  chunkBytes?: number
  pings?: number
}

export class NetworkProbeError extends Error {}

const DefaultBase = 'https://speed.cloudflare.com'

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

export async function measureLatency(
  options: NetworkProbeOptions
): Promise<{ latencyMs: number; jitterMs: number }> {
  const now = options.now ?? (() => performance.now())
  const base = options.baseUrl ?? DefaultBase
  const pings = options.pings ?? 6
  const samples: number[] = []
  for (let index = 0; index < pings; index += 1) {
    if (options.signal?.aborted === true) {
      throw new NetworkProbeError('The test was cancelled')
    }
    const started = now()
    const init: RequestInit = { cache: 'no-store' }
    if (options.signal !== undefined) {
      init.signal = options.signal
    }
    const response = await options.fetcher(`${base}/__down?bytes=0`, init)
    await response.arrayBuffer()
    if (!response.ok) {
      throw new NetworkProbeError('The speed test server did not answer')
    }
    if (index > 0) {
      samples.push(now() - started)
    }
    options.onProgress?.({ stage: 'latency', fraction: (index + 1) / pings, mbps: 0 })
  }
  const center = median(samples)
  const jitter = median(samples.map((sample) => Math.abs(sample - center)))
  return { latencyMs: center, jitterMs: jitter }
}

export async function measureUpload(options: NetworkProbeOptions): Promise<number> {
  const now = options.now ?? (() => performance.now())
  const base = options.baseUrl ?? DefaultBase
  const duration = options.durationMs ?? 6000
  const warmup = options.warmupMs ?? 1200
  const streams = options.streams ?? 3
  const chunk = new Uint8Array(options.chunkBytes ?? 2_000_000)
  const started = now()
  const events: { at: number; bytes: number }[] = []
  let failures = 0
  const controller = new AbortController()
  const abort = (): void => {
    controller.abort()
  }
  options.signal?.addEventListener('abort', abort)

  const report = (): void => {
    const elapsed = now() - started
    const total = events.reduce((sum, event) => sum + event.bytes, 0)
    options.onProgress?.({
      stage: 'upload',
      fraction: Math.min(elapsed / duration, 1),
      mbps: elapsed > 0 ? (total * 8) / (elapsed / 1000) / 1e6 : 0
    })
  }

  const stopped = (): boolean => controller.signal.aborted

  const worker = async (): Promise<void> => {
    while (now() - started < duration && !controller.signal.aborted) {
      try {
        const response = await options.fetcher(`${base}/__up`, {
          method: 'POST',
          body: chunk,
          signal: controller.signal,
          cache: 'no-store'
        })
        await response.arrayBuffer()
        if (!response.ok) {
          throw new NetworkProbeError('The speed test server refused the upload')
        }
        events.push({ at: now() - started, bytes: chunk.byteLength })
        report()
      } catch {
        if (stopped()) {
          return
        }
        failures += 1
        if (failures > streams * 3) {
          return
        }
      }
    }
  }

  const timer = setTimeout(abort, duration + 1500)
  try {
    await Promise.all(Array.from({ length: streams }, () => worker()))
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
  if (options.signal?.aborted === true) {
    throw new NetworkProbeError('The test was cancelled')
  }
  if (events.length === 0) {
    throw new NetworkProbeError('Could not reach the speed test server')
  }
  const steady = events.filter((event) => event.at >= warmup)
  const anchor = steady[0]
  const counted = anchor !== undefined && steady.length >= 2 ? steady.slice(1) : events
  const from = anchor !== undefined && steady.length >= 2 ? anchor.at : 0
  const last = Math.max(...counted.map((event) => event.at))
  const bytes = counted.reduce((sum, event) => sum + event.bytes, 0)
  const seconds = Math.max((last - from) / 1000, 0.001)
  return (bytes * 8) / seconds / 1e6
}

export async function measureNetwork(options: NetworkProbeOptions): Promise<NetworkResult> {
  const latency = await measureLatency(options)
  const uploadMbps = await measureUpload(options)
  return { uploadMbps, latencyMs: latency.latencyMs, jitterMs: latency.jitterMs }
}
