import { describe, expect, test } from 'bun:test'
import { snapMove, snapResize } from '../Source/Renderer/Services/SnapGuides'

const W = 1920
const H = 1080

describe('snapMove', () => {
  test('snaps the centre to the canvas centre and reports a centre guide', () => {
    const result = snapMove({ x: 906, y: 300, width: 100, height: 100 }, [], W, H, 1)
    expect(result.rect.x).toBe(910)
    const guide = result.guides.find((item) => item.kind === 'center' && item.axis === 'x')
    expect(guide?.position).toBe(960)
  })

  test('snaps both axes at once', () => {
    const result = snapMove({ x: 3, y: 1077 - 100, width: 100, height: 100 }, [], W, H, 1)
    expect(result.rect.x).toBe(0)
    expect(result.rect.y).toBe(980)
    expect(result.guides.filter((item) => item.kind === 'edge')).toHaveLength(2)
  })

  test('aligns with other sources', () => {
    const other = { x: 500, y: 100, width: 200, height: 100 }
    const result = snapMove({ x: 497, y: 600, width: 50, height: 50 }, [other], W, H, 1)
    expect(result.rect.x).toBe(500)
    expect(result.guides.some((item) => item.kind === 'source' && item.position === 500)).toBe(true)
  })

  test('uses the zoom level for the snap distance', () => {
    const rect = { x: 15, y: 300, width: 100, height: 100 }
    expect(snapMove(rect, [], W, H, 1).rect.x).toBe(15)
    expect(snapMove(rect, [], W, H, 0.25).rect.x).toBe(0)
  })

  test('leaves distant rectangles alone and reports no guides', () => {
    const rect = { x: 300, y: 300, width: 100, height: 100 }
    const result = snapMove(rect, [], W, H, 1)
    expect(result.rect).toEqual(rect)
    expect(result.guides).toHaveLength(0)
  })
})

describe('snapResize', () => {
  const start = { x: 100, y: 100, width: 200, height: 100 }

  test('snaps a dragged edge to the canvas centre', () => {
    const free = { x: 100, y: 100, width: 857, height: 100 }
    const result = snapResize(free, start, 'e', true, [], W, H, 1)
    expect(result.rect.x + result.rect.width).toBe(960)
    expect(result.guides.some((item) => item.kind === 'center')).toBe(true)
  })

  test('snaps the west edge to the canvas edge', () => {
    const free = { x: 4, y: 100, width: 296, height: 100 }
    const result = snapResize(free, start, 'w', true, [], W, H, 1)
    expect(result.rect.x).toBe(0)
    expect(result.rect.x + result.rect.width).toBe(300)
  })

  test('keeps the aspect ratio when a corner snaps', () => {
    const free = { x: 100, y: 100, width: 1822, height: 911 }
    const result = snapResize(free, start, 'se', true, [], W, H, 1)
    expect(result.rect.x + result.rect.width).toBe(1920)
    expect(result.rect.width / result.rect.height).toBeCloseTo(2)
    expect(result.rect.x).toBe(100)
    expect(result.rect.y).toBe(100)
  })

  test('does nothing far from any line', () => {
    const free = { x: 100, y: 100, width: 400, height: 220 }
    const result = snapResize(free, start, 'se', false, [], W, H, 1)
    expect(result.rect).toEqual(free)
    expect(result.guides).toHaveLength(0)
  })
})
