export const Languages = [
  { code: 'en', label: 'English (Default)' },
  { code: 'hu', label: 'Magyar' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
  { code: 'pl', label: 'Polski' },
  { code: 'tr', label: 'Türkçe' },
  { code: 'ru', label: 'Русский' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'zh', label: '简体中文' }
] as const

export type LanguageCode = (typeof Languages)[number]['code']

export const DefaultLanguage: LanguageCode = 'en'

export type Catalog = Readonly<Record<string, string>>

export function isLanguageCode(value: unknown): value is LanguageCode {
  return Languages.some((language) => language.code === value)
}

export function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function translate(
  catalog: Catalog | undefined,
  text: string,
  params?: Readonly<Record<string, string | number>>
): string {
  const key = normalise(text)
  const found = catalog?.[key]
  const result = found ?? key
  if (params === undefined) {
    return result
  }
  return result.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}
