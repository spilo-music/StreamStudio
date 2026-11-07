const Step = 160
const MinimumWidth = 640
const MaximumWidth = 1920

export function chooseCaptureWidth(cssWidth: number, pixelRatio: number): number {
  const pixels = Math.max(0, cssWidth) * Math.max(1, pixelRatio)
  const stepped = Math.ceil(pixels / Step) * Step
  return Math.min(MaximumWidth, Math.max(MinimumWidth, stepped))
}
