import { sceneLayers } from '../Source/Renderer/Services/SceneLayers'
import { expect, test } from 'bun:test'
import {
  CameraKind,
  MovieKind,
  layerRect,
  SceneCollection,
  sceneKey,
  ColorKind,
  TextKind,
  WindowKind,
  DisplayKind
} from '../Source/Renderer/Services/SceneCollection'

function memory() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value)
    },
    items
  }
}

test('scene and source order, properties, flags and selection survive restart', () => {
  const store = memory()
  const first = new SceneCollection(store)
  first.create('Production')
  first.order(['Production', 'Scene'])
  first.activate('Production')
  first.add(DisplayKind, 'Screen')
  first.display.value = 7
  first.add(TextKind, 'Caption')
  first.add(ColorKind, 'Background')
  first.setProperties('Caption', { value: 'Élő adás' })
  first.setProperties('Background', { value: '#112233' })
  first.update('Caption', { name: 'Name', locked: true })
  first.orderLayers(['Name', 'Background', 'Screen'])
  first.rename('Production', 'Live')
  const second = new SceneCollection(store)
  expect(second.list().map((s) => s.name)).toEqual(['Live', 'Scene'])
  expect(second.current.value.name).toBe('Live')
  expect(second.current.value.layers.map((l) => l.name)).toEqual(['Name', 'Background', 'Screen'])
  expect(second.display.value).toBe(7)
  expect(second.overlay.value).toEqual({ text: 'Élő adás', color: '#112233' })
  expect(() => second.setProperties('Name', { value: 'Override' })).toThrow('Unlock')
  second.update('Name', { visible: false })
  expect(new SceneCollection(store).overlay.value.text).toBe('')
})
test('switches the video source without storing window identities', () => {
  const store = memory()
  const scenes = new SceneCollection(store)
  scenes.add(WindowKind, 'Window')
  expect(scenes.video.value).toBe(WindowKind)
  expect(scenes.scene('Scene').layers.filter((l) => l.visible)).toHaveLength(1)
  expect(store.getItem(sceneKey)).not.toContain('pid')
  scenes.update('Display Capture', { visible: true })
  expect(new SceneCollection(store).video.value).toBe(DisplayKind)
})
test('invalid edits and storage failures do not replace the previous scene', () => {
  const store = memory()
  const scenes = new SceneCollection(store)
  scenes.title.value = 'Saved title'
  expect(() => {
    scenes.add(DisplayKind, 'Second')
  }).toThrow()
  expect(() => {
    scenes.order(['missing'])
  }).toThrow()
  expect(() => {
    scenes.remove('Scene')
  }).toThrow()
  store.setItem = () => {
    throw new Error('full')
  }
  expect(() => (scenes.title.value = 'Lost')).toThrow('full')
  expect(scenes.title.value).toBe('Saved title')
  expect(new SceneCollection(store).title.value).toBe('Saved title')
})
test('backs up invalid documents and restores defaults', () => {
  const store = memory()
  store.setItem(sceneKey, '{"version":1,"scenes":[]}')
  expect(new SceneCollection(store).video.value).toBe(DisplayKind)
  expect([...store.items.keys()].some((k) => k.startsWith(sceneKey + '.invalid.'))).toBeTrue()
})

test('layer transforms persist with cameras, movies and locked sources', () => {
  const storage = memory()
  const s = new SceneCollection(storage)
  s.add(CameraKind, 'Camera')
  s.add(MovieKind, 'Loop')
  s.add(MovieKind, 'Inset')
  s.update('Camera', { value: 'selected-device' })
  const bounds = { x: 120, y: 20, width: 640, height: 360 }
  s.geometry('Inset', bounds)
  expect(() => {
    s.geometry('Inset', { ...bounds, width: 0 })
  }).toThrow()
  s.update('Inset', { locked: true })
  expect(() => {
    s.geometry('Inset', { ...bounds, x: 14 })
  }).toThrow()
  const saved = new SceneCollection(storage)
  expect(saved.current.value.layers.map((l) => l.name)).toEqual([
    'Inset',
    'Loop',
    'Camera',
    'Display Capture'
  ])
  const inset = saved.current.value.layers[0]
  if (!inset) throw new Error('Missing inset')
  expect(layerRect(inset)).toEqual(bounds)
  expect(saved.properties('Camera').values.value).toBe('selected-device')
  expect(saved.properties('Loop').definitions[0]?.type).toBe('Path')
})

test('renderer uses the visible stack and never selects a camera implicitly', () => {
  const scene = new SceneCollection()
  scene.add(CameraKind, 'Camera')
  expect(() => sceneLayers(scene.current.value)).toThrow('Camera')
  scene.update('Camera', { value: 'chosen-id' })
  scene.add(MovieKind, 'Clip')
  expect(() => sceneLayers(scene.current.value)).toThrow('Clip')
  scene.update('Clip', { value: '/Movies/Clip.mov' })
  scene.orderLayers(['Camera', 'Clip', 'Display Capture'])
  expect(sceneLayers(scene.current.value).map((l) => l.kind)).toEqual(['Camera', 'Movie', 'Screen'])
  scene.update('Camera', { visible: false })
  scene.update('Display Capture', { visible: false })
  expect(sceneLayers(scene.current.value).map((l) => l.value)).toEqual(['/Movies/Clip.mov'])
})
