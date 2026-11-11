export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'other'

export interface GpuInfo {
  name: string
  vendor: GpuVendor
}

export interface HardwareInfo {
  cpuModel: string
  cpuThreads: number
  ramGb: number
  gpus: GpuInfo[]
  displayWidth: number
  displayHeight: number
}

export interface NetworkResult {
  uploadMbps: number
  latencyMs: number
  jitterMs: number
  server: string
}

export interface NetworkProgress {
  stage: 'latency' | 'upload'
  fraction: number
  mbps: number
}
