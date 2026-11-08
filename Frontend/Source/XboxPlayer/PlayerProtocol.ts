export interface CodecInfo {
  mimeType: string
  sdpFmtpLine?: string | undefined
}

export interface MetadataFrame {
  serverDataKey: number
  arrivalMs: number
  submittedMs: number
  decodedMs: number
  renderedMs: number
}

export interface RemoteCandidate {
  candidate: string
  sdpMid: string | null
  sdpMLineIndex: number | null
}

export const ReportClientMetadata = 8
export const ReportMetadata = 1
const ClientMetadataSize = 15
const HeaderSize = 14
const MetadataFrameSize = 28

export function orderCodecs<T extends CodecInfo>(capabilities: readonly T[]): T[] {
  const high: T[] = []
  const main: T[] = []
  const baseline: T[] = []
  const rest: T[] = []
  for (const codec of capabilities) {
    const mime = codec.mimeType
    const fmtp = codec.sdpFmtpLine ?? ''
    if (mime.includes('H264')) {
      if (fmtp.includes('profile-level-id=4d')) {
        high.push(codec)
      } else if (fmtp.includes('profile-level-id=42e')) {
        main.push(codec)
      } else if (fmtp.includes('profile-level-id=420')) {
        baseline.push(codec)
      }
    } else if (
      mime.includes('ulpfec') ||
      mime.includes('flexfec') ||
      mime.includes('VP9') ||
      mime.includes('VP8')
    ) {
      rest.push(codec)
    }
  }
  return [...high, ...main, ...baseline, ...rest]
}

export function hasH264(capabilities: readonly CodecInfo[]): boolean {
  return capabilities.some((codec) => codec.mimeType.includes('H264'))
}

export function stereoSdp(sdp: string): string {
  return sdp.replace('useinbandfec=1', 'useinbandfec=1; stereo=1')
}

export function clientMetadataPacket(now: number): ArrayBuffer {
  const buffer = new ArrayBuffer(ClientMetadataSize)
  const view = new DataView(buffer)
  view.setUint16(0, ReportClientMetadata, true)
  view.setUint32(2, 0, true)
  view.setFloat64(6, now, true)
  view.setUint8(14, 1)
  return buffer
}

export function metadataPacket(
  sequence: number,
  frames: readonly MetadataFrame[],
  now: number
): ArrayBuffer {
  const buffer = new ArrayBuffer(HeaderSize + 1 + MetadataFrameSize * frames.length)
  const view = new DataView(buffer)
  view.setUint16(0, ReportMetadata, true)
  view.setUint32(2, sequence, true)
  view.setFloat64(6, now, true)
  view.setUint8(HeaderSize, frames.length)
  let offset = HeaderSize + 1
  for (const frame of frames) {
    view.setUint32(offset, frame.serverDataKey >>> 0, true)
    view.setUint32(offset + 4, Math.max(0, Math.round(frame.arrivalMs)) >>> 0, true)
    view.setUint32(offset + 8, Math.max(0, Math.round(frame.submittedMs)) >>> 0, true)
    view.setUint32(offset + 12, Math.max(0, Math.round(frame.decodedMs)) >>> 0, true)
    view.setUint32(offset + 16, Math.max(0, Math.round(frame.renderedMs)) >>> 0, true)
    view.setUint32(offset + 20, Math.round(now) >>> 0, true)
    view.setUint32(offset + 24, Math.round(now) >>> 0, true)
    offset += MetadataFrameSize
  }
  return buffer
}

export function handshakeMessage(): string {
  return JSON.stringify({
    type: 'Handshake',
    version: 'messageV1',
    id: 'be0bfc6d-1e83-4c8a-90ed-fa8601c5a179',
    cv: '0'
  })
}

export function controlAuthorization(): string {
  return JSON.stringify({
    message: 'authorizationRequest',
    accessKey: '4BDB3609-C1F1-4195-9B37-FEFF45DA8B8E'
  })
}

export function gamepadChanged(index: number, added: boolean): string {
  return JSON.stringify({ message: 'gamepadChanged', gamepadIndex: index, wasAdded: added })
}

export function keyframeRequest(): string {
  return JSON.stringify({ message: 'videoKeyframeRequested', ifrRequested: true })
}

export function wrapMessage(target: string, data: unknown, id: string): string {
  return JSON.stringify({
    type: 'Message',
    content: JSON.stringify(data),
    id,
    target,
    cv: ''
  })
}

export function configurationMessages(newId: () => string): string[] {
  return [
    wrapMessage(
      '/streaming/systemUi/configuration',
      { version: [0, 2, 0], systemUis: [] },
      newId()
    ),
    wrapMessage(
      '/streaming/properties/clientappinstallidchanged',
      { clientAppInstallId: 'c97d7ee0-73b2-4239-bf1d-9d805a338429' },
      newId()
    ),
    wrapMessage('/streaming/characteristics/orientationchanged', { orientation: 0 }, newId()),
    wrapMessage(
      '/streaming/characteristics/touchinputenabledchanged',
      { touchInputEnabled: false },
      newId()
    ),
    wrapMessage('/streaming/characteristics/clientdevicecapabilities', {}, newId()),
    wrapMessage(
      '/streaming/characteristics/dimensionschanged',
      {
        horizontal: 1920,
        vertical: 1080,
        preferredWidth: 1920,
        preferredHeight: 1080,
        safeAreaLeft: 0,
        safeAreaTop: 0,
        safeAreaRight: 1920,
        safeAreaBottom: 1080,
        supportsCustomResolution: true
      },
      newId()
    )
  ]
}

export function transactionComplete(id: string, result: unknown): string {
  return JSON.stringify({
    type: 'TransactionComplete',
    content: JSON.stringify(result),
    id,
    cv: ''
  })
}

export function teredoEndpoint(address: string): { ip: string; port: number } | null {
  const parts = address.split(':')
  const portPart = parts[5]
  const ipFirst = parts[6]
  const ipSecond = parts[7]
  if (portPart === undefined || ipFirst === undefined || ipSecond === undefined) {
    return null
  }
  const hex = ipFirst + ipSecond
  const octet = (start: number): number => ~parseInt(hex.substring(start, start + 2), 16) & 0xff
  const port = ~parseInt(portPart.substring(0, 4), 16) & 0xffff
  if (Number.isNaN(port)) {
    return null
  }
  return {
    ip: `${String(octet(0))}.${String(octet(2))}.${String(octet(4))}.${String(octet(6))}`,
    port
  }
}

export function expandRemoteCandidates(candidates: readonly RemoteCandidate[]): RemoteCandidate[] {
  const expanded: RemoteCandidate[] = []
  for (const entry of candidates) {
    if (entry.candidate === 'a=end-of-candidates') {
      continue
    }
    const fields = entry.candidate.split(' ')
    const address = fields[4]
    if (fields.length > 4 && address !== undefined && address.startsWith('2001')) {
      const teredo = teredoEndpoint(address)
      if (teredo !== null) {
        expanded.push({
          candidate: `a=candidate:10 1 UDP 1 ${teredo.ip} 9002 typ host `,
          sdpMid: entry.sdpMid,
          sdpMLineIndex: entry.sdpMLineIndex
        })
        expanded.push({
          candidate: `a=candidate:11 1 UDP 1 ${teredo.ip} ${String(teredo.port)} typ host `,
          sdpMid: entry.sdpMid,
          sdpMLineIndex: entry.sdpMLineIndex
        })
      }
    }
    expanded.push(entry)
  }
  return expanded
}

export function parseRemoteCandidates(raw: readonly unknown[]): RemoteCandidate[] {
  const result: RemoteCandidate[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      continue
    }
    const entry = item as Record<string, unknown>
    if (typeof entry['candidate'] !== 'string') {
      continue
    }
    result.push({
      candidate: entry['candidate'],
      sdpMid: typeof entry['sdpMid'] === 'string' ? entry['sdpMid'] : null,
      sdpMLineIndex: typeof entry['sdpMLineIndex'] === 'number' ? entry['sdpMLineIndex'] : null
    })
  }
  return result
}
