import { describe, expect, test } from 'bun:test'
import { chooseCaptureWidth } from '../Source/Renderer/Services/PreviewSizing'

describe('chooseCaptureWidth', () => {
  test('rounds the displayed pixel width up to a step', () => {
    expect(chooseCaptureWidth(850, 1)).toBe(960)
    expect(chooseCaptureWidth(961, 1)).toBe(1120)
  })

  test('accounts for the device pixel ratio', () => {
    expect(chooseCaptureWidth(700, 1.5)).toBe(1120)
  })

  test('stays within the supported range', () => {
    expect(chooseCaptureWidth(100, 1)).toBe(640)
    expect(chooseCaptureWidth(0, 1)).toBe(640)
    expect(chooseCaptureWidth(4000, 2)).toBe(1920)
  })
})
