import { describe, expect, test } from 'bun:test'
import { buildReport, lastLines, redact } from '../Source/Main/Diagnostics/Report'

const home = 'C:\\Users\\Gellert'

describe('diagnostic report', () => {
  test('hides the user name, long tokens and stream addresses', () => {
    const text = [
      `Log in ${home}\\AppData\\Local`,
      'token=ya29.a0AfH6SMBxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
      'output to rtmp://live.example.test/app/live_123456_abcdef',
      'normal line'
    ].join('\n')
    const result = redact(text, home)
    expect(result).not.toContain('Gellert')
    expect(result).toContain('~')
    expect(result).not.toContain('ya29')
    expect(result).not.toContain('live_123456')
    expect(result).toContain('<stream address>')
    expect(result).toContain('normal line')
  })

  test('keeps the last lines only and skips blank ones', () => {
    expect(lastLines('a\n\nb\r\nc\n', 2)).toBe('b\nc')
    expect(lastLines('', 5)).toBe('')
  })

  test('builds a readable report that never repeats the home folder', () => {
    const report = buildReport({
      generatedAt: '2026-11-10T10:00:00.000Z',
      appVersion: '0.3.8',
      versions: { Electron: '45.0.0' },
      system: { Memory: '16 GB' },
      install: `Installed copy in ${home}\\AppData\\Local\\Programs\\StreamStudio`,
      updates: 'idle, current 0.3.8, available none',
      backend: 'Running, restarts 0, last exit code null',
      logTail: `[INFO] started in ${home}`,
      homeDirectory: home
    })
    expect(report).toContain('Version: 0.3.8')
    expect(report).toContain('== Backend log (last lines) ==')
    expect(report).toContain('Nothing was sent anywhere')
    expect(report).not.toContain('Gellert')
  })
})
