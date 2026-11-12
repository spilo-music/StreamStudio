import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DefaultLanguage, isLanguageCode, translate } from '@Common/I18n'
import type { LanguageCode } from '@Common/I18n'
import { catalogFor } from '@Common/Locales/Catalogs'

let language: LanguageCode = DefaultLanguage
let storagePath = ''

export function mt(text: string, params?: Readonly<Record<string, string | number>>): string {
  return translate(catalogFor(language), text, params)
}

export function currentMainLanguage(): LanguageCode {
  return language
}

export function loadMainLanguage(path: string): void {
  storagePath = path
  try {
    if (!existsSync(path)) {
      return
    }
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    const candidate =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)['language']
        : undefined
    if (isLanguageCode(candidate)) {
      language = candidate
    }
  } catch {
    language = DefaultLanguage
  }
}

export function setMainLanguage(next: LanguageCode): void {
  if (next === language) {
    return
  }
  language = next
  if (storagePath === '') {
    return
  }
  try {
    mkdirSync(dirname(storagePath), { recursive: true })
    writeFileSync(storagePath, JSON.stringify({ language: next }))
  } catch {
    void 0
  }
}
