import { ref } from 'vue'
import { DefaultLanguage, translate } from '@Common/I18n'
import type { Catalog, LanguageCode } from '@Common/I18n'
import { catalogFor } from '@Common/Locales/Catalogs'

const locale = ref<LanguageCode>(DefaultLanguage)

export function setLocale(code: LanguageCode): void {
  locale.value = code
  document.documentElement.lang = code
}

export function currentLocale(): LanguageCode {
  return locale.value
}

export function t(text: string, params?: Readonly<Record<string, string | number>>): string {
  const catalog: Catalog | undefined = catalogFor(locale.value)
  return translate(catalog, text, params)
}
