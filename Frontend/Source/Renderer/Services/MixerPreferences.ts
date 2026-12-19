import type { AudioChannelInfo } from '@Protocol/ProtocolTypes'
import { readProfile, writeProfile, type StoragePort } from './ProfileStorage'

export type MixerChannel = Pick<AudioChannelInfo, 'volume' | 'syncOffsetMs' | 'deviceId'>
const key = 'streamstudio.mixer.v1'
function validate(input: MixerChannel[]) {
  if (!Array.isArray(input) || input.length !== 2 || input[0]?.deviceId !== 'default')
    throw new Error('Invalid mixer profile')
  return input.map(({ volume, syncOffsetMs, deviceId }) => {
    if (
      !Number.isFinite(volume) ||
      volume < 0 ||
      volume > 2 ||
      !Number.isInteger(syncOffsetMs) ||
      syncOffsetMs < 0 ||
      syncOffsetMs > 2000 ||
      typeof deviceId !== 'string' ||
      !deviceId.trim()
    )
      throw new Error('Invalid mixer value')
    return { volume, syncOffsetMs, deviceId }
  })
}
export function mixerChannels(storage?: StoragePort): AudioChannelInfo[] {
  const initial = ['default', 'default'].map((deviceId) => ({
    deviceId,
    volume: 1,
    syncOffsetMs: 0
  }))
  const values = storage
    ? readProfile(storage, key, (raw) => validate(JSON.parse(raw) as MixerChannel[]), initial)
    : initial
  return values.map((value, i) => ({
    ...value,
    kind: i === 0 ? 'Output' : 'Input',
    name: i === 0 ? 'Desktop Audio' : 'Microphone',
    muted: true,
    monitoring: false
  }))
}
export function saveMixer(
  storage: StoragePort,
  channels: AudioChannelInfo[],
  index: number,
  next: AudioChannelInfo
) {
  const values = validate(channels.map((c, i) => (i === index ? next : c)))
  writeProfile(storage, key, validate(channels), values, (v) => JSON.stringify(v))
}
