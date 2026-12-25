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
  scene.display.value = 42
  scene.add(CameraKind, 'Camera')
  expect(() => sceneLayers(scene.composite())).toThrow('Camera')
  scene.update('Camera', { value: 'chosen-id' })
  scene.add(MovieKind, 'Clip')
  expect(() => sceneLayers(scene.composite())).toThrow('Clip')
  scene.update('Clip', { value: '/Movies/Clip.mov' })
  scene.orderLayers(['Camera', 'Clip', 'Display Capture'])
  expect(sceneLayers(scene.composite()).map((l) => l.kind)).toEqual(['Camera', 'Movie', 'Screen'])
  scene.update('Camera', { visible: false })
  scene.update('Display Capture', { visible: false })
  expect(sceneLayers(scene.composite()).map((l) => l.value)).toEqual(['/Movies/Clip.mov'])
})

test('movie gain and crop survive edits, restart and mute', () => {
  const storage = memory()
  const scene = new SceneCollection(storage)
  scene.display.value = 42
  scene.add(MovieKind, 'Video')
  scene.setProperties('Video', { value: '/Movies/Clip.mov' })
  scene.setProperties('Video', { volume: 35 })
  const effects = { rotation: -90, left: 25, right: 5, bottom: 3, top: 2, opacity: 60 }
  scene.transform('Video', effects)
  const saved = new SceneCollection(storage)
  expect(sceneLayers(saved.composite())[0]).toMatchObject({
    value: '/Movies/Clip.mov',
    gain: 0.35,
    effects
  })
  saved.setProperties('Video', { volume: 0 })
  expect(sceneLayers(saved.composite())[0]?.gain).toBe(0)
  expect(() => saved.setProperties('Video', { volume: 201 })).toThrow()
  saved.update('Video', { visible: false })
  expect(sceneLayers(saved.composite()).some((l) => l.kind === 'Movie')).toBe(false)
})

test('invalid and locked transforms preserve the saved scene', () => {
  const scene = new SceneCollection()
  scene.display.value = 42
  const fx = { rotation: 0, opacity: 100, left: 0, right: 0, top: 0, bottom: 0 }
  for (const patch of [
    { rotation: 181 },
    { opacity: -1 },
    { top: 50, bottom: 50 },
    { left: NaN }
  ]) {
    expect(() => {
      scene.transform('Display Capture', { ...fx, ...patch })
    }).toThrow()
  }
  scene.update('Display Capture', { locked: true })
  expect(() => {
    scene.transform('Display Capture', fx)
  }).toThrow('Unlock')
  expect(sceneLayers(scene.composite())[0]?.effects).toMatchObject(fx)
})

test('transition and chroma controls survive restart with bounded values', () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.display.value = 42
  scenes.setTransition('fade', 550)
  scenes.transform('Display Capture', { key: 2, strength: 70, saturation: 120 })
  const restored = new SceneCollection(storage)
  expect(restored.transition()).toEqual({ kind: 'fade', durationMs: 550 })
  expect(sceneLayers(restored.composite())[0]?.effects).toMatchObject({
    key: 2,
    strength: 70,
    opacity: 100,
    saturation: 120
  })
  expect(() => {
    restored.setTransition('invalid', 500)
  }).toThrow()
  expect(() => {
    restored.transform('Display Capture', { contrast: -5 })
  }).toThrow()
})

test('every legacy source kind has an explicit macOS support expectation', async () => {
  const { SourceCatalog } = await import('../Source/Renderer/Models/SourceCatalog')
  const pending = new Set([
    'game_capture',
    'xbox_console',
    'browser_source',
    'scene',
    'wasapi_input_capture',
    'wasapi_output_capture'
  ])
  const supported: string[] = []
  for (const { kind, label } of SourceCatalog) {
    const scene = new SceneCollection()
    scene.removeLayer('Display Capture')
    if (pending.delete(kind)) {
      expect(() => {
        scene.add(kind, label)
      }).toThrow('Supported sources')
      expect(scene.current.value.layers).toHaveLength(0)
    } else {
      scene.add(kind, label)
      expect(scene.current.value.layers[0]?.kind).toBe(kind)
      supported.push(kind)
    }
  }
  expect(pending.size).toBe(0)
  expect(supported.sort()).toEqual([
    'color_source_v3',
    'dshow_input',
    'ffmpeg_source',
    'image_source',
    'monitor_capture',
    'text_gdiplus',
    'window_capture'
  ])
})

test('nested devices follow their own scenes across reload without changing stored layers', () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.display.value = 11
  scenes.add(CameraKind, 'Front')
  scenes.update('Front', { value: 'camera-a' })
  scenes.create('Side')
  scenes.activate('Side')
  scenes.add(DisplayKind, 'Slides')
  scenes.add(CameraKind, 'Desk')
  scenes.update('Desk', { value: 'camera-b' })
  scenes.activate('Scene')
  scenes.toggleOverlay('Side')
  expect(() => sceneLayers(scenes.composite())).toThrow('Side / Slides')
  scenes.activate('Side')
  scenes.display.value = 22
  scenes.create('Program')
  scenes.activate('Program')
  scenes.toggleOverlay('Scene')
  scenes.toggleOverlay('Side')
  const saved = new SceneCollection(storage)
  const before = saved.snapshot()
  const output = saved.composite()
  expect(output.layers.every((layer) => layer.locked)).toBeTrue()
  expect(new Set(output.layers.map((l) => l.name)).size).toBe(6)
  expect(sceneLayers(output).map((l) => l.value)).toEqual([
    'camera-b',
    '22',
    'camera-b',
    '22',
    'camera-a',
    '11'
  ])
  expect(saved.snapshot()).toEqual(before)
})

test('linked scenes skip hidden devices and cannot enable a session-only window', () => {
  const scenes = new SceneCollection()
  scenes.add(WindowKind, 'Window')
  scenes.add(CameraKind, 'Hidden')
  scenes.update('Hidden', { visible: false })
  scenes.create('Program')
  scenes.activate('Program')
  expect(() => {
    scenes.toggleOverlay('Scene')
  }).toThrow('window')
  scenes.activate('Scene')
  scenes.update('Window', { visible: false })
  scenes.activate('Program')
  scenes.toggleOverlay('Scene')
  expect(sceneLayers(scenes.composite())).toEqual([])
  scenes.activate('Scene')
  expect(() => {
    scenes.update('Window', { visible: true })
  }).toThrow('window')
})
