export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Viewport {
  scale: number
  offsetX: number
  offsetY: number
}

export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export const HandleNames: readonly HandleName[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

const MinimumSize = 1
const SnapDistancePixels = 8

export function computeViewport(
  containerWidth: number,
  containerHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  fit: boolean
): Viewport {
  if (containerWidth <= 0 || containerHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0 }
  }
  const horizontal = containerWidth / canvasWidth
  const vertical = containerHeight / canvasHeight
  const scale = fit ? Math.min(horizontal, vertical) : Math.max(horizontal, vertical)
  return {
    scale,
    offsetX: (containerWidth - canvasWidth * scale) / 2,
    offsetY: (containerHeight - canvasHeight * scale) / 2
  }
}

export function toCanvas(viewport: Viewport, screenX: number, screenY: number) {
  return {
    x: (screenX - viewport.offsetX) / viewport.scale,
    y: (screenY - viewport.offsetY) / viewport.scale
  }
}

export function toScreen(viewport: Viewport, rect: Rect): Rect {
  return {
    x: rect.x * viewport.scale + viewport.offsetX,
    y: rect.y * viewport.scale + viewport.offsetY,
    width: rect.width * viewport.scale,
    height: rect.height * viewport.scale
  }
}

export function containsPoint(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height
}

export function resizeRect(
  rect: Rect,
  handle: HandleName,
  deltaX: number,
  deltaY: number,
  keepAspect: boolean
): Rect {
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.includes('n')
  const south = handle.includes('s')
  let left = rect.x
  let right = rect.x + rect.width
  let top = rect.y
  let bottom = rect.y + rect.height
  if (west) {
    left += deltaX
  }
  if (east) {
    right += deltaX
  }
  if (north) {
    top += deltaY
  }
  if (south) {
    bottom += deltaY
  }
  if (right - left < MinimumSize) {
    if (west) {
      left = right - MinimumSize
    } else {
      right = left + MinimumSize
    }
  }
  if (bottom - top < MinimumSize) {
    if (north) {
      top = bottom - MinimumSize
    } else {
      bottom = top + MinimumSize
    }
  }
  const corner = (west || east) && (north || south)
  if (keepAspect && corner) {
    const widthRatio = (right - left) / rect.width
    const heightRatio = (bottom - top) / rect.height
    const factor = Math.abs(widthRatio - 1) >= Math.abs(heightRatio - 1) ? widthRatio : heightRatio
    const width = Math.max(MinimumSize, rect.width * factor)
    const height = Math.max(MinimumSize, rect.height * factor)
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
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function snapAxis(start: number, size: number, limit: number, threshold: number): number {
  const candidates = [
    { edge: start, target: 0 },
    { edge: start + size / 2, target: limit / 2 },
    { edge: start + size, target: limit }
  ]
  let best = 0
  let bestDistance = threshold + 1
  for (const candidate of candidates) {
    const distance = Math.abs(candidate.edge - candidate.target)
    if (distance <= threshold && distance < bestDistance) {
      best = candidate.target - candidate.edge
      bestDistance = distance
    }
  }
  return start + best
}

export function snapToCanvas(
  rect: Rect,
  canvasWidth: number,
  canvasHeight: number,
  scale: number
): Rect {
  const threshold = SnapDistancePixels / scale
  return {
    ...rect,
    x: snapAxis(rect.x, rect.width, canvasWidth, threshold),
    y: snapAxis(rect.y, rect.height, canvasHeight, threshold)
  }
}
