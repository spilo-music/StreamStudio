import { expect, test } from 'bun:test'
import {
  SceneCollection,
  CameraKind,
  WindowKind,
  TextKind,
  ColorKind,
  MovieKind,
  sceneKey
} from '../Source/Renderer/Services/SceneCollection'
import { createDestination } from '../Source/Renderer/Services/Destinations'
import { FilterProfiles } from '../Source/Renderer/Services/FilterProfiles'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import { loadSettings } from '../Source/Renderer/Stores/SettingsStore'
import {
  exportStudio,
  parseStudio,
  installStudio,
  deviceChoices,
  pairDevices
} from '../Source/Renderer/Services/StudioProfile'

function memory() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => {
      data.set(name, value)
    },
    removeItem: (name: string) => {
      data.delete(name)
    }
  }
}
test('scene copies have independent transforms, bounded history and redo invalidation', () => {
  const scenes = new SceneCollection()
  scenes.add(TextKind, 'Label')
  scenes.duplicate('Scene')
  scenes.transform('Label', { opacity: 25 })
  expect(scenes.scene('Scene').layers[0]?.effects).toBeUndefined()
  scenes.undo()
  expect(scenes.current.value.layers[0]?.effects).toBeUndefined()
  scenes.undo(true)
  expect(scenes.current.value.layers[0]?.effects?.opacity).toBe(25)
  scenes.undo()
  scenes.rename('Scene copy', 'Another')
  expect(scenes.canRedo.value).toBeFalse()
  for (let i = 0; i < 32; i++) scenes.title.value = String(i)
  for (let i = 0; i < 30; i++) scenes.undo()
  expect(scenes.canUndo.value).toBeFalse()
})
test('grouped graphics follow renames and references cannot cycle or dangle', () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.add(TextKind, 'Title')
  scenes.add(ColorKind, 'Logo')
  scenes.groupGraphics()
  scenes.rename('Scene overlays', 'Graphics')
  const restored = new SceneCollection(storage)
  expect(restored.composite().layers.map((l) => l.name)).toEqual([
    'Graphics / Logo',
    'Graphics / Title',
    'Display Capture'
  ])
  expect(() => {
    restored.remove('Graphics')
  }).toThrow('Detach')
  restored.create('More')
  restored.activate('Graphics')
  restored.toggleOverlay('More')
  restored.activate('More')
  expect(() => {
    restored.toggleOverlay('Graphics')
  }).toThrow('itself')
  expect(() => {
    restored.toggleOverlay('Scene')
  }).toThrow('graphics')
  restored.add(MovieKind, 'Clip')
  expect(restored.composite(restored.scene('Scene')).layers[0]?.name).toBe('More / Clip')
})
test('portable profile restores all sections without destination credentials', async () => {
  const source = memory()
  const scenes = new SceneCollection(source)
  scenes.setTransition('fade', 550)
  scenes.add(TextKind, 'Élő')
  scenes.groupGraphics()
  const filters = new FilterProfiles(source)
  await filters.change(1, { kind: 'limiter', enabled: true, values: { threshold: -6 } }, () =>
    Promise.resolve()
  )
  const settings = createDefaultSettings()
  settings.stream.destinations.push({
    ...createDestination('custom', []),
    enabled: true,
    key: 'private-key',
    url: 'rtmps://example.org/live/private-path'
  })
  settings.video.fps = 59.94
  const raw = exportStudio(settings, scenes, filters)
  expect(raw).not.toContain('private-')
  const target = memory()
  installStudio(target, parseStudio(raw))
  const loaded = new SceneCollection(target)
  expect(loaded.composite().layers[0]?.value).toBe('Élő')
  expect(loaded.transition()).toEqual({ kind: 'fade', durationMs: 550 })
  expect(loadSettings(target).video.fps).toBe(59.94)
  expect(loadSettings(target).stream.destinations[0]?.enabled).toBeFalse()
  expect(new FilterProfiles(target).settings()[1]?.limiter).toBe(-6)
})
test('profile validation and interrupted writes leave existing data intact', () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.title.value = 'Original'
  const raw = exportStudio(createDefaultSettings(), scenes, new FilterProfiles())
  const before = [...storage.data].sort()
  for (const invalid of [
    '{',
    raw.replace('"version":1', '"version":2'),
    raw.replace('"fps":60', '"fps":0'),
    raw.replace('"isActive":true', '"isActive":false'),
    raw.replace('"durationMs":300', '"durationMs":-5')
  ]) {
    expect(() => {
      installStudio(storage, parseStudio(invalid))
    }).toThrow()
  }
  const profile = parseStudio(raw)
  const first = profile.collection.scenes[0]
  if (!first) throw Error('Missing fixture')
  first.title = 'Changed'
  const write = storage.setItem
  let fail = true
  storage.setItem = (k, v) => {
    if (fail && k === 'streamstudio.filters.v1') {
      fail = false
      throw new Error('full')
    }
    write(k, v)
  }
  expect(() => {
    installStudio(storage, profile)
  }).toThrow('full')
  expect([...storage.data].sort()).toEqual(before)
  expect(storage.getItem(sceneKey)).toContain('Original')
})

test('portable scenes forget device IDs even when importing a legacy v1 profile', () => {
  const scenes = new SceneCollection()
  scenes.display.value = 987654
  scenes.add(CameraKind, 'Lens')
  scenes.update('Lens', { value: 'old-camera' })
  scenes.add(WindowKind, 'Slides')
  scenes.update('Slides', { value: 'old-window' })
  const before = scenes.snapshot()
  const raw = exportStudio(createDefaultSettings(), scenes, new FilterProfiles())
  expect(raw).not.toContain('987654')
  expect(raw).not.toContain('old-camera')
  expect(raw).not.toContain('old-window')
  expect(scenes.snapshot()).toEqual(before)
  const legacy = JSON.stringify({ ...JSON.parse(raw), collection: before })
  const profile = parseStudio(legacy)
  expect(profile.collection).toEqual(parseStudio(raw).collection)
  const target = memory()
  installStudio(target, profile)
  const loaded = new SceneCollection(target)
  expect(loaded.display.value).toBeUndefined()
  expect(loaded.current.value.requireDisplayChoice).toBeTrue()
  expect(loaded.current.value.layers.every((l) => l.value === '')).toBeTrue()
  expect(deviceChoices(profile.collection).map((c) => c.source)).toEqual([
    'Lens',
    'Display Capture'
  ])
})

test('pairing is per scene, respects local device IDs and preserves transforms and locks', () => {
  const scenes = new SceneCollection()
  scenes.add(CameraKind, 'Lens')
  scenes.transform('Lens', { rotation: 15 })
  scenes.update('Lens', { locked: true, visible: false })
  scenes.duplicate('Scene')
  const profile = parseStudio(exportStudio(createDefaultSettings(), scenes, new FilterProfiles()))
  const choices = deviceChoices(profile.collection)
  const devices = {
    displays: [{ id: 12, width: 1920, height: 1080 }],
    cameras: [
      { id: 'a', name: 'USB' },
      { id: 'b', name: 'USB' }
    ]
  }
  for (const c of choices) {
    if (c.camera) c.id = c.scene === 'Scene' ? 'b' : 'a'
    else if (c.scene === 'Scene') c.id = 12
  }
  const paired = pairDevices(profile.collection, choices, devices)
  const target = memory()
  installStudio(target, { ...profile, collection: paired })
  const loaded = new SceneCollection(target)
  expect(loaded.scene('Scene').display).toBe(12)
  expect(loaded.scene('Scene').layers[0]).toMatchObject({
    value: 'b',
    locked: true,
    visible: false,
    effects: { rotation: 15 }
  })
  expect(loaded.scene('Scene copy').layers[0]?.value).toBe('a')
  expect(loaded.scene('Scene copy').display).toBeNull()
  expect(profile.collection.scenes[0]?.layers[0]?.value).toBe('')
  expect(() => pairDevices(profile.collection, choices, { ...devices, cameras: [] })).toThrow(
    'Camera unavailable'
  )
  expect(() => pairDevices(profile.collection, choices, { ...devices, displays: [] })).toThrow(
    'Display unavailable'
  )
  expect(new SceneCollection(target).snapshot()).toEqual(paired)
})
