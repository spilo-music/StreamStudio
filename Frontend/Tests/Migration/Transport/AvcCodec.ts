const FallbackCodec = 'avc1.4d401f'

function hex(value: number | undefined): string {
  return (value ?? 0).toString(16).padStart(2, '0')
}

export function parseAvcCodec(data: Uint8Array): string {
  const limit = Math.min(data.length - 7, 256)
  for (let index = 0; index < limit; index += 1) {
    const startCode = data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 1
    if (startCode && ((data[index + 3] ?? 0) & 0x1f) === 7) {
      return `avc1.${hex(data[index + 4])}${hex(data[index + 5])}${hex(data[index + 6])}`
    }
  }
  return FallbackCodec
}

export function splitNalUnits(data: Uint8Array): Uint8Array[] {
  const starts: number[] = []
  for (let index = 0; index + 2 < data.length; index += 1) {
    if (data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 1) {
      starts.push(index + 3)
      index += 2
    }
  }
  const units: Uint8Array[] = []
  starts.forEach((start, position) => {
    let end = starts[position + 1] === undefined ? data.length : (starts[position + 1] ?? 0) - 3
    while (end > start && data[end - 1] === 0) {
      end -= 1
    }
    if (end > start) {
      units.push(data.subarray(start, end))
    }
  })
  return units
}

function nalType(unit: Uint8Array): number {
  return (unit[0] ?? 0) & 0x1f
}

export interface AvcSample {
  description: Uint8Array | null
  data: Uint8Array
}

export function toAvcSample(data: Uint8Array): AvcSample {
  const units = splitNalUnits(data)
  const sps = units.find((unit) => nalType(unit) === 7)
  const pps = units.find((unit) => nalType(unit) === 8)
  const payload = units.filter((unit) => {
    const type = nalType(unit)
    return type !== 7 && type !== 8 && type !== 9
  })
  const size = payload.reduce((total, unit) => total + 4 + unit.length, 0)
  const output = new Uint8Array(size)
  const view = new DataView(output.buffer)
  let offset = 0
  for (const unit of payload) {
    view.setUint32(offset, unit.length)
    output.set(unit, offset + 4)
    offset += 4 + unit.length
  }
  let description: Uint8Array | null = null
  if (sps !== undefined && pps !== undefined && sps.length >= 4) {
    description = new Uint8Array(11 + sps.length + pps.length)
    const header = new DataView(description.buffer)
    description[0] = 1
    description[1] = sps[1] ?? 0
    description[2] = sps[2] ?? 0
    description[3] = sps[3] ?? 0
    description[4] = 0xff
    description[5] = 0xe1
    header.setUint16(6, sps.length)
    description.set(sps, 8)
    description[8 + sps.length] = 1
    header.setUint16(9 + sps.length, pps.length)
    description.set(pps, 11 + sps.length)
  }
  return { description, data: output }
}
