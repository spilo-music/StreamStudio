import type { VideoSettings } from '../Models/SettingsModel'

function resolution(value: string): [number, number] | null {
  const match = /^(\d{3,4})\s*[xX×]\s*(\d{3,4})$/.exec(value)
  if (!match) return null
  const width = Number(match[1]),
    height = Number(match[2])
  if (width < 320 || width > 3840 || height < 180 || height > 2160 || width % 2 || height % 2)
    return null
  return [width, height]
}

export function videoProfile({
  outputResolution,
  recordingResolution,
  fps,
  downscaleFilter
}: VideoSettings) {
  if (!(Number.isInteger(fps) && fps >= 1 && fps <= 120) && ![23.976, 29.97, 59.94].includes(fps))
    return null
  const stream = resolution(outputResolution)
  const file = recordingResolution === '' ? stream : resolution(recordingResolution)
  if (!stream || !file) return null
  const [width, height] = stream
  const recording = file[0] === width && file[1] === height ? undefined : file
  return { width, height, recording, fps, quality: downscaleFilter === 'High quality' }
}

export function profileLabel(p: ReturnType<typeof videoProfile>): string {
  if (!p) return ''
  const size = String(p.width) + '×' + String(p.height)
  return (
    (p.recording ? 'Live ' + size + ' · REC ' + p.recording.join('×') : size) +
    ' · ' +
    String(p.fps)
  )
}
