import { FilterProfiles } from '../Source/Renderer/Services/FilterProfiles'
import { expect, test } from 'bun:test'
import { createDefaultSettings } from '../Source/Renderer/Models/SettingsModel'
import { createDestination } from '../Source/Renderer/Services/Destinations'
import { loadSettings, saveSettings } from '../Source/Renderer/Stores/SettingsStore'
import { SceneCollection, sceneKey, TextKind } from '../Source/Renderer/Services/SceneCollection'

function memory() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => {
      data.set(name, value)
    }
  }
}
const key = 'streamstudio.settings'

test('legacy settings are versioned without storing keys in either snapshot', () => {
  const storage = memory()
  const old = createDefaultSettings()
  old.stream.destinations.push({ ...createDestination('twitch', []), key: 'secret-test' })
  old.video.fps = 59.94
  storage.setItem(key, JSON.stringify(old))
  const loaded = loadSettings(storage)
  expect(loaded.stream.destinations[0]?.key).toBe('')
  const next = structuredClone(old)
  next.video.fps = 30
  saveSettings(storage, old, next)
  expect(loadSettings(storage).video.fps).toBe(30)
  expect(storage.getItem(key)).toContain('"version":1')
  for (const raw of storage.data.values()) expect(raw).not.toContain('secret-test')
  storage.setItem(key, '{"version":1,"video":{"fps":"wrong"}}')
  expect(loadSettings(storage).video.fps).toBe(59.94)
  expect(old.stream.destinations[0]?.key).toBe('secret-test')
})

test('failed primary write keeps the last persisted settings', () => {
  const storage = memory()
  const old = createDefaultSettings()
  old.video.fps = 25
  storage.setItem(key, JSON.stringify(old))
  const failing = {
    ...storage,
    setItem: (name: string, value: string) => {
      if (name === key) throw new Error('full')
      storage.setItem(name, value)
    }
  }
  expect(() => {
    saveSettings(failing, old, createDefaultSettings())
  }).toThrow('full')
  expect(loadSettings(storage).video.fps).toBe(25)
})

test('invalid active scene restores the previous validated layers even on a full disk', () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.create('Live')
  scenes.activate('Live')
  scenes.add(TextKind, 'Caption')
  scenes.rename('Live', 'Edited')
  storage.setItem(sceneKey, '{broken')
  const restored = new SceneCollection({
    ...storage,
    setItem: () => {
      throw new Error('full')
    }
  })
  expect(restored.current.value.name).toBe('Live')
  expect(restored.overlay.value.text).toBe('Caption')
  expect(storage.getItem(sceneKey)).toBe('{broken')
})

test('queued filter edits survive restart, failed native writes roll back', async () => {
  const storage = memory()
  const profiles = new FilterProfiles(storage)
  const apply = () => Promise.resolve()
  const limiter = { kind: 'limiter', enabled: true, values: { threshold: -6 } }
  const noise = { kind: 'noise_suppress', enabled: true, values: { method: 'rnnoise' } }
  await Promise.all([profiles.change(1, limiter, apply), profiles.change(1, noise, apply)])
  await profiles
    .change(1, { ...limiter, enabled: false }, () => Promise.reject(new Error('offline')))
    .catch((err: unknown) => {
      expect(String(err)).toContain('offline')
    })
  const restored = new FilterProfiles(storage)
  expect(restored.settings()[1]?.limiter).toBe(-6)
  expect(restored.settings()[1]?.denoise).toBe(true)
  expect(restored.settings()[0]?.limiter).toBeNull()
})

test('live switches reject concurrent edits and restore the active scene on native failure', async () => {
  const storage = memory()
  const scenes = new SceneCollection(storage)
  scenes.create('Live')
  const failure = await scenes
    .switchLive('Live', () => {
      expect(() => {
        scenes.remove('Live')
      }).toThrow('in progress')
      return Promise.reject(new Error('renderer unavailable'))
    })
    .catch((error: unknown) => String(error))
  expect(failure).toContain('renderer unavailable')
  expect(new SceneCollection(storage).current.value.name).toBe('Scene')
  await scenes.switchLive('Live', () => Promise.resolve())
  expect(new SceneCollection(storage).current.value.name).toBe('Live')
  storage.setItem = () => {
    throw new Error('full')
  }
  let sent = false
  await scenes
    .switchLive('Scene', () => {
      sent = true
      return Promise.resolve()
    })
    .catch(() => undefined)
  expect(sent).toBeFalse()
  expect(scenes.current.value.name).toBe('Live')
})
