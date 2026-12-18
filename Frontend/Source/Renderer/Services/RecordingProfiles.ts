export const recordingProfiles = [
  { label: 'High · 12 Mb/s', value: 'High Quality', kbps: 12000 },
  { label: 'Very high · 24 Mb/s', value: 'Indistinguishable Quality', kbps: 24000 }
]

export function recordingTarget(quality: string): number {
  return recordingProfiles.find((profile) => profile.value === quality)?.kbps ?? 12000
}

export function validFolder(name: string): boolean {
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    !name.trim().startsWith('.') &&
    !/[/:\\]/.test(name) &&
    !/\p{Cc}/u.test(name)
  )
}
