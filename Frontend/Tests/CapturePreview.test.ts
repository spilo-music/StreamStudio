import { expect, test } from 'bun:test'
import { decodeFrame, formatElapsed } from '../Source/Renderer/Services/CapturePreview'
test('reads little-endian dimensions and RGBA bytes', () => {
  const data = new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 255])
  expect(Array.from(decodeFrame(data.buffer).pixels)).toEqual([1, 2, 3, 255])
})
test('rejects short headers and mismatched pixel counts', () => {
  expect(() => decodeFrame(new ArrayBuffer(7))).toThrow()
  expect(() => decodeFrame(new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0]).buffer)).toThrow()
})
test('elapsed recording time crosses minute and hour boundaries', () => {
  expect(formatElapsed(59999)).toBe('00:00:59')
  expect(formatElapsed(60000)).toBe('00:01:00')
  expect(formatElapsed(3661000)).toBe('01:01:01')
})
