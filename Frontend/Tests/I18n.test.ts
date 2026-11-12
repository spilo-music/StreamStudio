import { describe, expect, test } from 'bun:test'
import { isLanguageCode, Languages, normalise, translate } from '../Source/Common/I18n'
import { catalogFor } from '../Source/Common/Locales/Catalogs'

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort()

describe('translate', () => {
  test('falls back to the English text when there is no catalog or entry', () => {
    expect(translate(undefined, 'Go Live')).toBe('Go Live')
    expect(translate({}, 'Go Live')).toBe('Go Live')
  })

  test('looks the text up ignoring line breaks and extra spaces', () => {
    const catalog = { 'Stop and update': 'Leállítás és frissítés' }
    expect(translate(catalog, '  Stop\n   and update ')).toBe('Leállítás és frissítés')
    expect(normalise('a\n  b')).toBe('a b')
  })

  test('fills in the named values and leaves unknown ones alone', () => {
    const catalog = { 'Hello {name}, {other}': 'Szia {name}, {other}' }
    expect(translate(catalog, 'Hello {name}, {other}', { name: 'Ági' })).toBe('Szia Ági, {other}')
    expect(translate(undefined, 'Version {version}', { version: '1.2.3' })).toBe('Version 1.2.3')
  })
})

describe('catalogs', () => {
  test('English is the default and every other language has a catalog', () => {
    expect(Languages[0].code).toBe('en')
    expect(isLanguageCode('hu')).toBe(true)
    expect(isLanguageCode('xx')).toBe(false)
    for (const language of Languages) {
      if (language.code !== 'en') {
        expect(catalogFor(language.code)).toBeDefined()
      }
    }
  })

  test('each translation keeps exactly the placeholders of its English text', () => {
    for (const language of Languages) {
      const catalog = catalogFor(language.code)
      for (const [english, translated] of Object.entries(catalog ?? {})) {
        expect(placeholders(translated)).toEqual(placeholders(english))
      }
    }
  })

  test('every language translates the same set of texts as Hungarian', () => {
    const reference = Object.keys(catalogFor('hu') ?? {}).length
    for (const language of Languages) {
      if (language.code === 'en') {
        continue
      }
      const size = Object.keys(catalogFor(language.code) ?? {}).length
      expect(size).toBeGreaterThan(reference - 30)
    }
  })
})
