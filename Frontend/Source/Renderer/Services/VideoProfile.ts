import type { VideoSettings } from '../Models/SettingsModel'

export function videoProfile({ outputResolution, fps, downscaleFilter }: VideoSettings) {
  const match = /^(\d{3,4})\s*[xX×]\s*(\d{3,4})$/.exec(outputResolution)
  if (!match || !Number.isInteger(fps) || fps < 1 || fps > 120) return null
  const width = Number(match[1]),
    height = Number(match[2])
  if (width < 320 || width > 3840 || height < 180 || height > 2160 || width % 2 || height % 2)
    return null
  return { width, height, fps, quality: downscaleFilter === 'High quality' }
}
