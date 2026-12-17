export function decodeFrame(frame: ArrayBuffer) {
  if (frame.byteLength < 8) throw new Error('Missing frame header')
  const header = new DataView(frame)
  const width = header.getUint32(0, true)
  const height = header.getUint32(4, true)
  if (
    !width ||
    !height ||
    width > 640 ||
    height > 640 ||
    frame.byteLength !== 8 + width * height * 4
  )
    throw new Error('Invalid preview frame')
  return { width, height, pixels: new Uint8ClampedArray(frame, 8) }
}
export function drawFrame(canvas: HTMLCanvasElement, frame: ArrayBuffer) {
  const { width, height, pixels } = decodeFrame(frame)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Preview unavailable')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
}
