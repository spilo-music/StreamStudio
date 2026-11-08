import type { GpuVendor } from '@Common/SystemContract'

const Vendors: Record<number, GpuVendor> = {
  0x10de: 'nvidia',
  0x1002: 'amd',
  0x1022: 'amd',
  0x8086: 'intel'
}

export function vendorFromId(vendorId: number): GpuVendor {
  return Vendors[vendorId] ?? 'other'
}
