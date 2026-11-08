import type { HandleName, Rect } from './PreviewGeometry'

export type GuideKind = 'center' | 'edge' | 'source'
export type GuideAxis = 'x' | 'y'

export interface Guide {
  axis: GuideAxis
  position: number
  start: number
  end: number
  kind: GuideKind
}

export interface SnapResult {
  rect: Rect
  guides: Guide[]
}

interface Line {
  position: number
  start: number
  end: number
  kind: GuideKind
}

interface Hit {
  delta: number
}

export const SnapDistancePixels = 8
const Epsilon = 0.5
const MinimumSize = 1

function linesFor(
  axis: GuideAxis,
  targets: readonly Rect[],
  canvasWidth: number,
  canvasHeight: number
): Line[] {
  const length = axis === 'x' ? canvasWidth : canvasHeight
  const cross = axis === 'x' ? canvasHeight : canvasWidth
  const lines: Line[] = [
    { position: 0, start: 0, end: cross, kind: 'edge' },
    { position: length / 2, start: 0, end: cross, kind: 'center' },
    { position: length, start: 0, end: cross, kind: 'edge' }
  ]
  for (const target of targets) {
    const origin = axis === 'x' ? target.x : target.y
    const extent = axis === 'x' ? target.width : target.height
    const start = axis === 'x' ? target.y : target.x
    const end = start + (axis === 'x' ? target.height : target.width)
    for (const position of [origin, origin + extent / 2, origin + extent]) {
      lines.push({ position, start, end, kind: 'source' })
    }
  }
  return lines
}

function nearest(values: readonly number[], lines: readonly Line[], threshold: number): Hit | null {
  let best: Hit | null = null
  for (const value of values) {
    for (const line of lines) {
      const delta = line.position - value
      const rank = line.kind === 'center' ? Math.abs(delta) - 0.01 : Math.abs(delta)
      if (Math.abs(delta) <= threshold && (best === null || rank < Math.abs(best.delta))) {
        best = { delta }
      }
    }
  }
  return best
}

function guidesFor(
  axis: GuideAxis,
  values: readonly number[],
  rect: Rect,
  lines: readonly Line[]
): Guide[] {
  const crossStart = axis === 'x' ? rect.y : rect.x
  const crossEnd = crossStart + (axis === 'x' ? rect.height : rect.width)
  const found = new Map<string, Guide>()
  for (const value of values) {
    for (const line of lines) {
      if (Math.abs(line.position - value) > Epsilon) {
        continue
      }
      const key = `${axis}:${line.position.toFixed(2)}:${line.kind}`
      const existing = found.get(key)
      found.set(key, {
        axis,
        position: line.position,
        start: Math.min(line.start, crossStart, existing?.start ?? Infinity),
        end: Math.max(line.end, crossEnd, existing?.end ?? -Infinity),
        kind: line.kind
      })
    }
  }
  return [...found.values()]
}

function centerPoints(origin: number, extent: number): number[] {
  return [origin, origin + extent / 2, origin + extent]
}

export function snapMove(
  rect: Rect,
  targets: readonly Rect[],
  canvasWidth: number,
  canvasHeight: number,
  scale: number
): SnapResult {
  const threshold = SnapDistancePixels / scale
  const xLines = linesFor('x', targets, canvasWidth, canvasHeight)
  const yLines = linesFor('y', targets, canvasWidth, canvasHeight)
  const xHit = nearest(centerPoints(rect.x, rect.width), xLines, threshold)
  const yHit = nearest(centerPoints(rect.y, rect.height), yLines, threshold)
  const snapped = { ...rect, x: rect.x + (xHit?.delta ?? 0), y: rect.y + (yHit?.delta ?? 0) }
  return {
    rect: snapped,
    guides: [
      ...guidesFor('x', centerPoints(snapped.x, snapped.width), snapped, xLines),
      ...guidesFor('y', centerPoints(snapped.y, snapped.height), snapped, yLines)
    ]
  }
}

export function snapResize(
  free: Rect,
  start: Rect,
  handle: HandleName,
  keepAspect: boolean,
  targets: readonly Rect[],
  canvasWidth: number,
  canvasHeight: number,
  scale: number
): SnapResult {
  const threshold = SnapDistancePixels / scale
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.includes('n')
  const south = handle.includes('s')
  let left = free.x
  let right = free.x + free.width
  let top = free.y
  let bottom = free.y + free.height
  const xLines = linesFor('x', targets, canvasWidth, canvasHeight)
  const yLines = linesFor('y', targets, canvasWidth, canvasHeight)
  const horizontal = west || east
  const vertical = north || south
  const xHit = horizontal ? nearest([west ? left : right], xLines, threshold) : null
  const yHit = vertical ? nearest([north ? top : bottom], yLines, threshold) : null

  if (keepAspect && horizontal && vertical) {
    const aspect = start.width / start.height
    const useX = xHit !== null && (yHit === null || Math.abs(xHit.delta) <= Math.abs(yHit.delta))
    let width = right - left
    let height = bottom - top
    if (useX) {
      width = Math.max(MinimumSize, width + (west ? -xHit.delta : xHit.delta))
      height = Math.max(MinimumSize, width / aspect)
    } else if (yHit !== null) {
      height = Math.max(MinimumSize, height + (north ? -yHit.delta : yHit.delta))
      width = Math.max(MinimumSize, height * aspect)
    }
    if (west) {
      left = right - width
    } else {
      right = left + width
    }
    if (north) {
      top = bottom - height
    } else {
      bottom = top + height
    }
  } else {
    if (xHit !== null) {
      if (west) {
        left = Math.min(left + xHit.delta, right - MinimumSize)
      } else {
        right = Math.max(right + xHit.delta, left + MinimumSize)
      }
    }
    if (yHit !== null) {
      if (north) {
        top = Math.min(top + yHit.delta, bottom - MinimumSize)
      } else {
        bottom = Math.max(bottom + yHit.delta, top + MinimumSize)
      }
    }
  }

  const rect = { x: left, y: top, width: right - left, height: bottom - top }
  const guides = [
    ...(horizontal ? guidesFor('x', [west ? left : right], rect, xLines) : []),
    ...(vertical ? guidesFor('y', [north ? top : bottom], rect, yLines) : [])
  ]
  return { rect, guides }
}
