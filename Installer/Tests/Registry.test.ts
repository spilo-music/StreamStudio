import { describe, expect, test } from 'bun:test'
import { parseRegExport, Registry } from '../Source/Main/Registry'

const exported = [
  'Windows Registry Editor Version 5.00',
  '',
  '[HKEY_CURRENT_USER\\Software\\X]',
  '"DisplayVersion"="1.2.3"',
  '"InstallLocation"="C:\\\\Users\\\\Gell\u00e9rt\\\\Apps"',
  ''
].join('\r\n')

describe('registry export parsing', () => {
  test('keeps accented folder names and unescapes backslashes', () => {
    expect(parseRegExport(exported, 'InstallLocation')).toBe('C:\\Users\\Gell\u00e9rt\\Apps')
    expect(parseRegExport(exported, 'DisplayVersion')).toBe('1.2.3')
    expect(parseRegExport(exported, 'Missing')).toBe('')
  })

  test('reads an existing install through reg export', async () => {
    const calls: string[][] = []
    const registry = new Registry(
      (_file, args) => {
        calls.push(args)
        return Promise.resolve({ code: 0, stdout: '' })
      },
      () => Promise.resolve(exported),
      () => 'unused.reg'
    )
    expect(await registry.readInstall()).toEqual({
      dir: 'C:\\Users\\Gell\u00e9rt\\Apps',
      version: '1.2.3'
    })
    expect(calls[0]?.[0]).toBe('export')
  })

  test('returns nothing when the key is missing or unreadable', async () => {
    const missing = new Registry(
      () => Promise.resolve({ code: 1, stdout: '' }),
      () => Promise.resolve(null),
      () => 'unused.reg'
    )
    expect(await missing.readInstall()).toBeNull()
    const unreadable = new Registry(
      () => Promise.resolve({ code: 0, stdout: '' }),
      () => Promise.resolve(null),
      () => 'unused.reg'
    )
    expect(await unreadable.readInstall()).toBeNull()
  })
})
