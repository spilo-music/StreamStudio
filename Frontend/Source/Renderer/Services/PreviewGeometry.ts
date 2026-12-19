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

export interface ViewBox {
  left: number
  right: number
  top: number
  bottom: number
}

const ViewInset = 1
const MinimumVisibleSpan = 2

function clampToSpan(value: number, limit: number): number {
  return Math.min(Math.max(value, ViewInset), Math.max(limit - ViewInset, ViewInset))
}

export function clampToView(rect: Rect, width: number, height: number): ViewBox {
  const left = clampToSpan(rect.x, width)
  const top = clampToSpan(rect.y, height)
  return {
    left,
    right: Math.max(clampToSpan(rect.x + rect.width, width), left + MinimumVisibleSpan),
    top,
    bottom: Math.max(clampToSpan(rect.y + rect.height, height), top + MinimumVisibleSpan)
  }
}

export function clipSegment(start: number, end: number, limit: number): [number, number] | null {
  const from = Math.max(Math.min(start, end), 0)
  const to = Math.min(Math.max(start, end), limit)
  return to > from ? [from, to] : null
}

export function keepInside(value: number, margin: number, limit: number): number {
  if (limit <= margin * 2) {
    return limit / 2
  }
  return Math.min(Math.max(value, margin), limit - margin)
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

export function rotatePoint(rect: Rect, x: number, y: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180
  const c = Math.cos(radians),
    s = Math.sin(radians)
  const cx = rect.x + rect.width / 2,
    cy = rect.y + rect.height / 2
  return { x: cx + (x - cx) * c - (y - cy) * s, y: cy + (x - cx) * s + (y - cy) * c }
}
export function rotatedBounds(rect: Rect, degrees: number) {
  const radians = (degrees * Math.PI) / 180
  const c = Math.abs(Math.cos(radians)),
    s = Math.abs(Math.sin(radians))
  const width = rect.width * c + rect.height * s,
    height = rect.height * c + rect.width * s
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height
  }
}
export function resizeRotated(
  rect: Rect,
  handle: HandleName,
  dx: number,
  dy: number,
  keepAspect: boolean,
  angle: number
) {
  const centerX = rect.x + rect.width / 2,
    centerY = rect.y + rect.height / 2
  const point = rotatePoint(rect, centerX + dx, centerY + dy, -angle)
  const next = resizeRect(rect, handle, point.x - centerX, point.y - centerY, keepAspect)
  const center = rotatePoint(rect, next.x + next.width / 2, next.y + next.height / 2, angle)
  return { ...next, x: center.x - next.width / 2, y: center.y - next.height / 2 }
}
