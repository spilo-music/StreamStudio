import { expect, test } from 'bun:test'
import {
  SceneCollection,
  TextKind,
  ColorKind,
  DisplayKind
} from '../Source/Renderer/Services/SceneCollection'
import {
  rotatePoint,
  resizeRotated,
  rotatedBounds
} from '../Source/Renderer/Services/PreviewGeometry'
import { mixerChannels, saveMixer } from '../Source/Renderer/Services/MixerPreferences'

test('multi-source clipboard preserves stacking order, uniquifies names and isolates edits', () => {
  const scene = new SceneCollection()
  scene.add(TextKind, 'Title')
  scene.add(ColorKind, 'Box')
  scene.transform('Title', { rotation: 34 })
  scene.copyLayers(['Title', 'Box'])
  expect(scene.pasteLayers()).toEqual(['Box copy', 'Title copy'])
  scene.update('Title copy', { value: 'Changed' })
  expect(scene.current.value.layers.find((l) => l.name === 'Title')?.value).toBe('Title')
  scene.removeLayers(['Title copy', 'Box copy'])
  scene.undo()
  expect(scene.current.value.layers).toHaveLength(5)
  scene.create('Other')
  scene.activate('Other')
  expect(scene.pasteLayers()).toEqual(['Box', 'Title'])
  expect(scene.current.value.layers[1]?.effects?.rotation).toBe(34)
})
test('device conflicts and locked batch removal do not change the scene', () => {
  const scene = new SceneCollection()
  scene.add(TextKind, 'Title')
  scene.update('Title', { locked: true })
  scene.copyLayers(['Display Capture', 'Title'])
  const snapshot = scene.snapshot()
  expect(() => {
    scene.pasteLayers()
  }).toThrow('device')
  expect(() => {
    scene.removeLayers(['Display Capture', 'Title'])
  }).toThrow('Unlock')
  expect(scene.snapshot()).toEqual(snapshot)
  expect(scene.video.value).toBe(DisplayKind)
})
test('rotated resize keeps the opposite corner anchored and scales local axes', () => {
  const rect = { x: 100, y: 50, width: 200, height: 100 }
  for (const degrees of [-135, -30, 0, 45, 90, 180]) {
    const anchor = rotatePoint(rect, rect.x, rect.y, degrees)
    const next = resizeRotated(rect, 'se', 44, 21, true, degrees)
    const fixed = rotatePoint(next, next.x, next.y, degrees)
    expect(fixed.x).toBeCloseTo(anchor.x, 7)
    expect(fixed.y).toBeCloseTo(anchor.y, 7)
    expect(next.width / next.height).toBeCloseTo(2, 7)
  }
  expect(rotatedBounds(rect, 90).width).toBeCloseTo(100)
  expect(resizeRotated(rect, 'e', 0, 10, false, 90).width).toBeCloseTo(210)
})
test('mixer retains levels, delay and device but never starts listening after reload', () => {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    }
  }
  const initial = mixerChannels(storage)
  const mic = initial[1]
  if (!mic) throw Error('Missing input')
  saveMixer(storage, initial, 1, {
    ...mic,
    volume: 0.65,
    syncOffsetMs: 180,
    deviceId: 'usb',
    muted: false,
    monitoring: true
  })
  const loaded = mixerChannels(storage)
  expect(loaded[1]).toMatchObject({
    volume: 0.65,
    syncOffsetMs: 180,
    deviceId: 'usb',
    muted: true,
    monitoring: false
  })
  expect(loaded[0]).toEqual(initial[0])
  expect(() => {
    saveMixer(storage, loaded, 1, { ...mic, volume: NaN })
  }).toThrow()
  expect(mixerChannels(storage)).toEqual(loaded)
})
