import { describe, expect, test } from 'bun:test'
import { toAccelerator } from '../Source/Main/Hotkeys/Accelerator'
import { neighbourScene } from '../Source/Renderer/Services/UseHotkeyActions'

describe('global hotkey accelerators', () => {
  test('converts the keys the field records', () => {
    expect(toAccelerator('Ctrl+Shift+M')).toBe('CommandOrControl+Shift+M')
    expect(toAccelerator('Alt+F9')).toBe('Alt+F9')
    expect(toAccelerator('F10')).toBe('F10')
    expect(toAccelerator('Ctrl+ArrowRight')).toBe('CommandOrControl+Right')
    expect(toAccelerator('Ctrl+ ')).toBe('CommandOrControl+Space')
  })

  test('refuses plain letters and anything malformed', () => {
    expect(toAccelerator('M')).toBeNull()
    expect(toAccelerator('')).toBeNull()
    expect(toAccelerator('Ctrl+')).toBeNull()
    expect(toAccelerator('Ctrl+Ctrl+M')).toBeNull()
    expect(toAccelerator('Super+M')).toBeNull()
    expect(toAccelerator('Ctrl+Alt+Shift+Meta+M')).toBeNull()
    expect(toAccelerator('Ctrl+F99')).toBeNull()
    expect(toAccelerator('Ctrl+Backspace')).toBeNull()
  })
})

describe('scene switching hotkeys', () => {
  const names = ['Intro', 'Game', 'Outro']

  test('steps forward and back and wraps around', () => {
    expect(neighbourScene(names, 'Intro', 1)).toBe('Game')
    expect(neighbourScene(names, 'Outro', 1)).toBe('Intro')
    expect(neighbourScene(names, 'Intro', -1)).toBe('Outro')
    expect(neighbourScene(names, 'Game', -1)).toBe('Intro')
  })

  test('does nothing with fewer than two scenes and copes with no active scene', () => {
    expect(neighbourScene(['Only'], 'Only', 1)).toBeNull()
    expect(neighbourScene([], null, 1)).toBeNull()
    expect(neighbourScene(names, null, 1)).toBe('Intro')
    expect(neighbourScene(names, 'Missing', 1)).toBe('Intro')
  })
})
