export const DefaultUpdateUrl = 'https://updates.strmstudio.hu/'
export const FirstCheckDelayMs = 45_000
export const CheckIntervalMs = 6 * 60 * 60 * 1000
export const InstallMarker = 'StreamStudio.install.json'

export function resolveUpdateUrl(override: string | undefined): string {
  const candidate = override !== undefined && override !== '' ? override : DefaultUpdateUrl
  const url = new URL(candidate)
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('The update address must use https')
  }
  return url.href.endsWith('/') ? url.href : `${url.href}/`
}
