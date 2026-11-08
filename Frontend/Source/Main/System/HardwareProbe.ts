import { cpus, totalmem } from 'node:os'
import { app, screen } from 'electron'
import type { GpuInfo, HardwareInfo } from '@Common/SystemContract'
import { vendorFromId } from './GpuVendor'

interface RawGpu {
  vendorId?: number
  deviceId?: number
  driverVendor?: string
}

async function readGpus(): Promise<GpuInfo[]> {
  try {
    const info = (await app.getGPUInfo('basic')) as { gpuDevice?: RawGpu[] }
    return (info.gpuDevice ?? []).map((device) => ({
      name: device.driverVendor ?? `GPU ${(device.deviceId ?? 0).toString(16)}`,
      vendor: vendorFromId(device.vendorId ?? 0)
    }))
  } catch {
    return []
  }
}

export async function probeHardware(): Promise<HardwareInfo> {
  const processors = cpus()
  const display = screen.getPrimaryDisplay()
  return {
    cpuModel: processors[0]?.model.trim() ?? 'Unknown processor',
    cpuThreads: processors.length,
    ramGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
    gpus: await readGpus(),
    displayWidth: Math.round(display.size.width * display.scaleFactor),
    displayHeight: Math.round(display.size.height * display.scaleFactor)
  }
}
