import type { NetworkProgress, NetworkResult } from '@Common/SystemContract'

export interface ProbeSocket {
  binaryType: string
  readonly bufferedAmount: number
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: (() => void) | null
  onclose: (() => void) | null
  send(data: Uint8Array): void
  close(): void
}

export type ProbeSocketFactory = (url: string, protocol: string) => ProbeSocket

export interface ProbeTarget {
  url: string
  label: string
}

export interface NetworkProbeOptions {
  locate?: (signal?: AbortSignal) => Promise<ProbeTarget[]>
  connect?: ProbeSocketFactory
  signal?: AbortSignal
  onProgress?: (progress: NetworkProgress) => void
  durationMs?: number
  warmupMs?: number
  connectTimeoutMs?: number
}

export class NetworkProbeError extends Error {}

const Protocol = 'net.measurementlab.ndt.v7'
const LocateUrl = 'https://locate.measurementlab.net/v2/nearest/ndt/ndt7?client_name=StreamStudio'
const UploadKey = 'wss:///ndt/v7/upload'
const MinimumMessageBytes = 1 << 13
const MaximumMessageBytes = 1 << 20
const MaximumUnconfirmedBytes = 48 * 1024 * 1024
const BufferLimitFactor = 7
const MaximumServers = 3
const MaximumBurst = 64

export interface Sample {
  elapsedMs: number
  bytes: number
  roundTripMs: number
  minRoundTripMs: number
  varianceMs: number
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

function numberAt(source: Record<string, unknown>, key: string): number {
  const value = source[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export function parseSample(text: string): Sample | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null
  }
  const info = (parsed as Record<string, unknown>)['TCPInfo']
  if (typeof info !== 'object' || info === null) {
    return null
  }
  const tcp = info as Record<string, unknown>
  const elapsed = numberAt(tcp, 'ElapsedTime')
  const bytes = numberAt(tcp, 'BytesReceived')
  if (elapsed <= 0 || bytes < 0) {
    return null
  }
  return {
    elapsedMs: elapsed / 1000,
    bytes,
    roundTripMs: numberAt(tcp, 'RTT') / 1000,
    minRoundTripMs: numberAt(tcp, 'MinRTT') / 1000,
    varianceMs: numberAt(tcp, 'RTTVar') / 1000
  }
}

export function summarise(samples: readonly Sample[], warmupMs: number): NetworkResult | null {
  const last = samples[samples.length - 1]
  if (last === undefined || last.bytes === 0) {
    return null
  }
  const steady = samples.filter((sample) => sample.elapsedMs >= warmupMs)
  const from = steady.length >= 2 ? steady[0] : undefined
  const bytes = from === undefined ? last.bytes : last.bytes - from.bytes
  const milliseconds = from === undefined ? last.elapsedMs : last.elapsedMs - from.elapsedMs
  if (milliseconds <= 0) {
    return null
  }
  const minimum = samples.map((sample) => sample.minRoundTripMs).filter((value) => value > 0)
  const rounds = samples.map((sample) => sample.roundTripMs).filter((value) => value > 0)
  const latency = minimum.length > 0 ? Math.min(...minimum) : median(rounds)
  return {
    uploadMbps: (bytes * 8) / (milliseconds / 1000) / 1e6,
    latencyMs: latency,
    jitterMs: median(samples.map((sample) => sample.varianceMs).filter((value) => value > 0)),
    server: ''
  }
}

export async function locateTargets(signal?: AbortSignal): Promise<ProbeTarget[]> {
  const init: RequestInit = { cache: 'no-store' }
  if (signal !== undefined) {
    init.signal = signal
  }
  const response = await fetch(LocateUrl, init)
  if (!response.ok) {
    throw new NetworkProbeError('The Measurement Lab server list could not be loaded')
  }
  const body = (await response.json()) as { results?: unknown }
  const results = Array.isArray(body.results) ? (body.results as unknown[]) : []
  const targets: ProbeTarget[] = []
  for (const result of results) {
    if (typeof result !== 'object' || result === null) {
      continue
    }
    const entry = result as { urls?: Record<string, unknown>; location?: Record<string, unknown> }
    const url = entry.urls?.[UploadKey]
    if (typeof url !== 'string') {
      continue
    }
    const city = entry.location?.['city']
    const country = entry.location?.['country']
    const label = [city, country].filter(
      (part): part is string => typeof part === 'string' && part !== ''
    )
    targets.push({ url, label: label.join(', ') })
  }
  return targets
}

export function connectWebSocket(url: string, protocol: string): ProbeSocket {
  return new WebSocket(url, protocol) as unknown as ProbeSocket
}

function uploadTo(
  target: ProbeTarget,
  options: NetworkProbeOptions
): Promise<NetworkResult | null> {
  const connect = options.connect ?? connectWebSocket
  const duration = options.durationMs ?? 8000
  const warmup = options.warmupMs ?? 1500
  const connectTimeout = options.connectTimeoutMs ?? 6000
  return new Promise<NetworkResult | null>((resolve, reject) => {
    const samples: Sample[] = []
    let socket: ProbeSocket
    try {
      socket = connect(target.url, Protocol)
    } catch {
      resolve(null)
      return
    }
    socket.binaryType = 'arraybuffer'
    let opened = false
    let finished = false
    let startedAt = 0
    let sent = 0
    let confirmed = 0
    let size = MinimumMessageBytes
    let pump: ReturnType<typeof setTimeout> | null = null
    let deadline: ReturnType<typeof setTimeout> | null = null
    const payload = new Uint8Array(MaximumMessageBytes)

    const finish = (failure?: Error): void => {
      if (finished) {
        return
      }
      finished = true
      if (pump !== null) {
        clearTimeout(pump)
      }
      if (deadline !== null) {
        clearTimeout(deadline)
      }
      clearTimeout(connectTimer)
      options.signal?.removeEventListener('abort', cancel)
      socket.onopen = null
      socket.onmessage = null
      socket.onerror = null
      socket.onclose = null
      try {
        socket.close()
      } catch {
        void 0
      }
      if (failure !== undefined) {
        reject(failure)
        return
      }
      const result = summarise(samples, warmup)
      resolve(result === null ? null : { ...result, server: target.label })
    }

    const cancel = (): void => {
      finish(new NetworkProbeError('The test was cancelled'))
    }

    const connectTimer = setTimeout(() => {
      if (!opened) {
        finish()
      }
    }, connectTimeout)
    options.signal?.addEventListener('abort', cancel)
    if (options.signal?.aborted === true) {
      cancel()
      return
    }

    const send = (): void => {
      if (finished) {
        return
      }
      if (Date.now() - startedAt >= duration) {
        finish()
        return
      }
      for (
        let burst = 0;
        burst < MaximumBurst &&
        socket.bufferedAmount < size * BufferLimitFactor &&
        sent - confirmed < MaximumUnconfirmedBytes;
        burst += 1
      ) {
        socket.send(payload.subarray(0, size))
        sent += size
        if (size < MaximumMessageBytes && size < sent / 16) {
          size = Math.min(size * 2, MaximumMessageBytes)
        }
      }
      pump = setTimeout(send, 4)
    }

    socket.onopen = (): void => {
      opened = true
      clearTimeout(connectTimer)
      startedAt = Date.now()
      deadline = setTimeout(() => {
        finish()
      }, duration + 2000)
      send()
    }
    socket.onmessage = (event): void => {
      if (typeof event.data !== 'string') {
        return
      }
      const sample = parseSample(event.data)
      if (sample === null) {
        return
      }
      samples.push(sample)
      confirmed = sample.bytes
      options.onProgress?.({
        stage: 'upload',
        fraction: Math.min((Date.now() - startedAt) / duration, 1),
        mbps: (sample.bytes * 8) / (sample.elapsedMs / 1000) / 1e6
      })
    }
    socket.onerror = (): void => {
      finish()
    }
    socket.onclose = (): void => {
      finish()
    }
  })
}

export async function measureNetwork(options: NetworkProbeOptions): Promise<NetworkResult> {
  options.onProgress?.({ stage: 'latency', fraction: 0, mbps: 0 })
  let targets: ProbeTarget[]
  try {
    targets = await (options.locate ?? locateTargets)(options.signal)
  } catch (error) {
    if (options.signal?.aborted === true) {
      throw new NetworkProbeError('The test was cancelled')
    }
    throw error instanceof NetworkProbeError
      ? error
      : new NetworkProbeError('Could not reach Measurement Lab. Check your internet connection.')
  }
  if (targets.length === 0) {
    throw new NetworkProbeError('Measurement Lab returned no test server')
  }
  for (const target of targets.slice(0, MaximumServers)) {
    options.onProgress?.({ stage: 'latency', fraction: 1, mbps: 0 })
    const result = await uploadTo(target, options)
    if (result !== null) {
      return result
    }
  }
  throw new NetworkProbeError('None of the Measurement Lab servers could be reached')
}
