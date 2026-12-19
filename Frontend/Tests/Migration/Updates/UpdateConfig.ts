export const DefaultUpdateUrl = 'https://updates.strmstudio.hu/'
export const FirstCheckDelayMs = 45_000
export const CheckIntervalMs = 6 * 60 * 60 * 1000
export const InstallMarker = 'StreamStudio.install.json'

export function secureBaseUrl(candidate: string): string {
  const url = new URL(candidate)
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('The update address must use https')
  }
  return url.href.endsWith('/') ? url.href : `${url.href}/`
}

export function resolveUpdateUrl(override: string | undefined): string {
  return secureBaseUrl(override !== undefined && override !== '' ? override : DefaultUpdateUrl)
}
