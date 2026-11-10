import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { site } from '../Source/Config/SiteConfig'

describe('site configuration', () => {
  test('points at an installer that matches the shown version', () => {
    expect(site.downloadUrl.startsWith('https://')).toBe(true)
    expect(site.downloadUrl).toContain(`StreamStudio-Setup-${site.version}.exe`)
  })

  test('shows a well formed checksum', () => {
    expect(site.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  test('only accepts a plausible contact address, or none', () => {
    expect(site.contactEmail === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(site.contactEmail)).toBe(
      true
    )
  })

  test('has every screenshot the page uses', () => {
    const page = readFileSync(resolve(import.meta.dirname, '../Source/App.vue'), 'utf8')
    const used = [...page.matchAll(/\/screens\/[\w-]+\.webp/g)].map((match) => match[0])
    expect(used.length).toBeGreaterThan(3)
    for (const path of used) {
      expect(() =>
        readFileSync(resolve(import.meta.dirname, '../public', `.${path}`))
      ).not.toThrow()
    }
  })
})
