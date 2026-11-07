import { describe, expect, test } from 'bun:test'
import {
  computeViewport,
  containsPoint,
  resizeRect,
  snapToCanvas,
  toCanvas,
  toScreen
} from '../Source/Renderer/Services/PreviewGeometry'

describe('computeViewport', () => {
  test('letterboxes when fitting', () => {
    const viewport = computeViewport(800, 600, 1920, 1080, true)
    expect(viewport.scale).toBeCloseTo(800 / 1920)
    expect(viewport.offsetX).toBeCloseTo(0)
    expect(viewport.offsetY).toBeCloseTo((600 - 1080 * (800 / 1920)) / 2)
  })

  test('crops when filling', () => {
    const viewport = computeViewport(800, 600, 1920, 1080, false)
    expect(viewport.scale).toBeCloseTo(600 / 1080)
    expect(viewport.offsetX).toBeLessThan(0)
    expect(viewport.offsetY).toBeCloseTo(0)
  })

  test('falls back to identity for empty containers', () => {
    expect(computeViewport(0, 0, 1920, 1080, true)).toEqual({ scale: 1, offsetX: 0, offsetY: 0 })
  })

  test('maps between screen and canvas space', () => {
    const viewport = computeViewport(960, 540, 1920, 1080, true)
    expect(toCanvas(viewport, 480, 270)).toEqual({ x: 960, y: 540 })
    expect(toScreen(viewport, { x: 0, y: 0, width: 1920, height: 1080 })).toEqual({
      x: 0,
      y: 0,
      width: 960,
      height: 540
    })
  })
})

describe('resizeRect', () => {
  const rect = { x: 100, y: 100, width: 400, height: 200 }

  test('moves only the dragged edge', () => {
    expect(resizeRect(rect, 'e', 50, 999, false)).toEqual({
      x: 100,
      y: 100,
      width: 450,
      height: 200
    })
    expect(resizeRect(rect, 'n', 999, -20, false)).toEqual({
      x: 100,
      y: 80,
      width: 400,
      height: 220
    })
  })

  test('keeps the aspect ratio on corners', () => {
    const result = resizeRect(rect, 'se', 200, 10, true)
    expect(result.x).toBe(100)
    expect(result.y).toBe(100)
    expect(result.width / result.height).toBeCloseTo(2)
    expect(result.width).toBeCloseTo(600)
  })

  test('stretches freely on corners without the aspect lock', () => {
    expect(resizeRect(rect, 'nw', -50, -50, false)).toEqual({
      x: 50,
      y: 50,
      width: 450,
      height: 250
    })
  })

  test('never collapses below one pixel', () => {
    const result = resizeRect(rect, 'w', 5000, 0, false)
    expect(result.width).toBe(1)
    expect(result.x + result.width).toBe(500)
  })
})

describe('hit testing and snapping', () => {
  test('detects points inside a rectangle', () => {
    expect(containsPoint({ x: 10, y: 10, width: 20, height: 20 }, 15, 15)).toBe(true)
    expect(containsPoint({ x: 10, y: 10, width: 20, height: 20 }, 31, 15)).toBe(false)
  })

  test('snaps edges and centre to the canvas', () => {
    const snapped = snapToCanvas({ x: 3, y: 0, width: 100, height: 100 }, 1920, 1080, 1)
    expect(snapped.x).toBe(0)
    const centred = snapToCanvas({ x: 906, y: 400, width: 100, height: 100 }, 1920, 1080, 1)
    expect(centred.x).toBe(910)
  })

  test('leaves distant rectangles alone', () => {
    const rect = { x: 300, y: 300, width: 100, height: 100 }
    expect(snapToCanvas(rect, 1920, 1080, 1)).toEqual(rect)
  })
})
