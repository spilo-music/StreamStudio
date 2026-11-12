import type { Catalog, LanguageCode } from '../I18n'
import { De } from './De'
import { Es } from './Es'
import { Fr } from './Fr'
import { Hu } from './Hu'
import { It } from './It'
import { Ja } from './Ja'
import { Ko } from './Ko'
import { Pl } from './Pl'
import { Pt } from './Pt'
import { Ru } from './Ru'
import { Tr } from './Tr'
import { Zh } from './Zh'

const catalogs: Partial<Record<LanguageCode, Catalog>> = {
  hu: Hu,
  fr: Fr,
  de: De,
  es: Es,
  it: It,
  pt: Pt,
  pl: Pl,
  tr: Tr,
  ru: Ru,
  ja: Ja,
  ko: Ko,
  zh: Zh
}

export function catalogFor(code: LanguageCode): Catalog | undefined {
  return catalogs[code]
}
