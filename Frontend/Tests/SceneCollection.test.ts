import { expect, test } from 'bun:test'
import {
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
