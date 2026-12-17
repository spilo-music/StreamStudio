import { expect, test } from 'bun:test'
import { decodeFrame } from '../Source/Renderer/Services/CapturePreview'
test('reads little-endian dimensions and RGBA bytes', () => {
  const data = new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 255])
  expect(Array.from(decodeFrame(data.buffer).pixels)).toEqual([1, 2, 3, 255])
})
test('rejects short headers and mismatched pixel counts', () => {
  expect(() => decodeFrame(new ArrayBuffer(7))).toThrow()
  expect(() => decodeFrame(new Uint8Array([1, 0, 0, 0, 1, 0, 0, 0]).buffer)).toThrow()
})
