import { describe, expect, test } from 'bun:test'
import {
  clampToView,
  clipSegment,
  computeViewport,
  containsPoint,
  keepInside,
  phoneCrop,
  resizeRect,
  toCanvas,
  toScreen
} from '../Source/Renderer/Services/PreviewGeometry'

describe('clampToView', () => {
  test('keeps a box that is inside the view as it is', () => {
    expect(clampToView({ x: 40, y: 30, width: 100, height: 60 }, 800, 600)).toEqual({
      left: 40,
      right: 140,
      top: 30,
      bottom: 90
    })
  })

  test('pins a box that extends past every side to the edges of the view', () => {
    expect(clampToView({ x: -500, y: -400, width: 3000, height: 2500 }, 800, 600)).toEqual({
      left: 1,
      right: 799,
      top: 1,
      bottom: 599
    })
  })

  test('keeps a box that left the view on one side visible as a thin strip', () => {
    const box = clampToView({ x: 2000, y: 100, width: 300, height: 100 }, 800, 600)
    expect(box.right - box.left).toBeGreaterThanOrEqual(2)
    expect(box.right).toBeLessThanOrEqual(799 + 2)
    expect(box.left).toBe(799)
  })

  test('never returns a negative size for a view that is not measured yet', () => {
    const box = clampToView({ x: 10, y: 10, width: 50, height: 50 }, 0, 0)
    expect(box.right - box.left).toBeGreaterThanOrEqual(2)
    expect(box.bottom - box.top).toBeGreaterThanOrEqual(2)
  })

  test('gives the same box for every step beyond the edge, so nothing moves', () => {
    const results = [900, 1200, 5000, 100000].map((far) =>
      clampToView({ x: 100, y: 100, width: far, height: far }, 800, 600)
    )
    const [first] = results
    for (const box of results) {
      expect(box).toEqual(first as typeof box)
    }
  })
})

describe('clipSegment', () => {
  test('keeps a segment that fits', () => {
    expect(clipSegment(10, 90, 100)).toEqual([10, 90])
  })

  test('cuts both ends to the limit', () => {
    expect(clipSegment(-50, 300, 200)).toEqual([0, 200])
  })

  test('drops a segment outside the limit', () => {
    expect(clipSegment(300, 500, 200)).toBeNull()
    expect(clipSegment(-90, -10, 200)).toBeNull()
  })

  test('accepts a reversed segment', () => {
    expect(clipSegment(90, 10, 100)).toEqual([10, 90])
  })
})

describe('keepInside', () => {
  test('leaves a value that is far enough from the edges', () => {
    expect(keepInside(50, 4, 100)).toBe(50)
  })

  test('moves a value that is too close to an edge in', () => {
    expect(keepInside(0, 4, 100)).toBe(4)
    expect(keepInside(100, 4, 100)).toBe(96)
  })

  test('centres in a view that is too small for the margin', () => {
    expect(keepInside(0, 4, 6)).toBe(3)
  })
})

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
})

describe('phoneCrop', () => {
  test('takes a centred 9:16 column from a landscape canvas', () => {
    const crop = phoneCrop(1920, 1080)
    expect(crop.height).toBe(1080)
    expect(crop.width).toBeCloseTo(607.5)
    expect(crop.x).toBeCloseTo((1920 - 607.5) / 2)
    expect(crop.y).toBe(0)
  })

  test('takes a centred band from a canvas that is already narrower than 9:16', () => {
    const crop = phoneCrop(500, 1920)
    expect(crop.width).toBe(500)
    expect(crop.height).toBeCloseTo(888.9, 0)
    expect(crop.y).toBeCloseTo((1920 - crop.height) / 2)
  })

  test('is empty for a canvas that is not known yet', () => {
    expect(phoneCrop(0, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })
})
