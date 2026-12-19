import type { StoragePort } from './ProfileStorage'
import { readProfile, writeProfile } from './ProfileStorage'
import type { Rect } from './PreviewGeometry'
import { computed, shallowRef } from 'vue'
import type { SourceInfo, SceneInfo, PropertyDefinition, JsonValue } from '@Protocol/ProtocolTypes'

export const sceneKey = 'streamstudio.scenes.v1'
export const DisplayKind = 'monitor_capture'
export const WindowKind = 'window_capture'
export const TextKind = 'text_gdiplus'
export const ColorKind = 'color_source_v3'
export const ImageKind = 'image_source'
export const CameraKind = 'dshow_input'
export const MovieKind = 'ffmpeg_source'
export const supportedSourceKinds: readonly string[] = [
  CameraKind,
  MovieKind,
  DisplayKind,
  WindowKind,
  TextKind,
  ColorKind,
  ImageKind
]
export const defaultEffects = {
  key: 0,
  strength: 50,
  brightness: 0,
  contrast: 100,
  saturation: 100,
  rotation: 0,
  opacity: 100,
  left: 0,
  right: 0,
  top: 0,
  bottom: 0
}
export type Effects = typeof defaultEffects
export interface Layer extends SourceInfo {
  value: string
  rect?: Rect
  effects?: Partial<Effects>
  volume?: number
}
export function layerRect(l: Layer): Rect {
  if (l.rect) return { ...l.rect }
  if (l.kind === CameraKind) return { x: 1424, y: 16, width: 480, height: 270 }
  if (l.kind === ImageKind) return { x: 20, y: 1020, width: 40, height: 40 }
  if (l.kind === TextKind) return { x: 64, y: 1016, width: 336, height: 48 }
  if (l.kind === ColorKind) return { x: 16, y: 1016, width: 384, height: 48 }
  return { x: 0, y: 0, width: 1920, height: 1080 }
}
interface Scene extends SceneInfo {
  layers: Layer[]
  display: number | null
  title: string
}
type Collection = { version: number; scenes: Scene[] }
export type { StoragePort } from './ProfileStorage'
function check(condition: unknown, message = 'Invalid scene collection'): asserts condition {
  if (!condition) throw new Error(message)
}
function unique(items: { name: string }[]) {
  check(
    items.every((s) => typeof s.name === 'string' && s.name.trim()) &&
      new Set(items.map((s) => s.name)).size === items.length,
    'Names must be nonempty and unique'
  )
}
function validate(data: Collection) {
  check(
    data.version === 1 &&
      Array.isArray(data.scenes) &&
      data.scenes.filter((s) => s.isActive).length === 1,
    'Keep exactly one active scene'
  )
  unique(data.scenes)
  for (const s of data.scenes) {
    check(
      typeof s.isActive === 'boolean' &&
        Array.isArray(s.layers) &&
        typeof s.title === 'string' &&
        s.title.length <= 48
    )
    check(s.display === null || (Number.isSafeInteger(s.display) && s.display > 0))
    unique(s.layers)
    const used = new Set<string>()
    for (const l of s.layers) {
      check(
        supportedSourceKinds.includes(l.kind),
        'Supported sources: Display Capture, Window Capture, Camera, Media, Text, Image and Color Source.'
      )
      if (l.effects !== undefined) {
        const {
          rotation,
          opacity,
          left,
          right,
          top,
          bottom,
          key,
          strength,
          brightness,
          contrast,
          saturation
        } = { ...defaultEffects, ...l.effects }
        check(
          [0, 1, 2].includes(key) &&
            [strength, brightness, contrast, saturation].every(Number.isFinite) &&
            strength >= 0 &&
            strength <= 100 &&
            Math.abs(brightness) <= 100 &&
            contrast >= 0 &&
            contrast <= 200 &&
            saturation >= 0 &&
            saturation <= 200,
          'Invalid color settings'
        )
        check(
          [rotation, opacity, left, right, top, bottom].every(Number.isFinite) &&
            Math.abs(rotation) <= 180 &&
            opacity >= 0 &&
            opacity <= 100 &&
            Math.min(left, right, top, bottom) >= 0 &&
            left + right <= 99 &&
            top + bottom <= 99,
          'Invalid transform'
        )
      }
      if (l.volume !== undefined)
        check(
          l.kind === MovieKind && Number.isFinite(l.volume) && l.volume >= 0 && l.volume <= 200,
          'Invalid media volume'
        )
      if (l.rect !== undefined) {
        const { x, y, width, height } = l.rect
        check(
          [x, y, width, height].every(Number.isFinite) &&
            Math.abs(x) <= 16384 &&
            Math.abs(y) <= 16384 &&
            width >= 1 &&
            height >= 1 &&
            width <= 16384 &&
            height <= 16384,
          'Invalid layer bounds'
        )
      }
      check(
        l.kind === MovieKind || !used.has(l.kind),
        'One source of each type per scene is supported.'
      )
      used.add(l.kind)
      check(
        typeof l.visible === 'boolean' &&
          typeof l.locked === 'boolean' &&
          typeof l.value === 'string'
      )
      if (l.kind === ColorKind)
        check(/^#[0-9a-f]{6}$/i.test(l.value), 'Enter a six-digit hex color.')
      if (l.kind === ImageKind)
        check(
          !l.value ||
            (l.value.length <= 20000 && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(l.value)),
          'Choose a valid logo.'
        )
      if (l.kind === TextKind) check(l.value.length <= 48, 'Use up to 48 characters.')
    }
    check(
      s.layers.filter((l) => l.visible && isVideo(l)).length <= 1,
      'Hide the current video source before enabling another.'
    )
  }
  return data
}
function isVideo(l: Layer) {
  return l.kind === DisplayKind || l.kind === WindowKind
}
function active(data: Collection) {
  const scene = data.scenes.find((s) => s.isActive)
  check(scene)
  return scene
}
function ordered<T extends { name: string }>(items: T[], names: string[]) {
  check(items.length === names.length)
  return names.map((name) => {
    const item = items.find((i) => i.name === name)
    check(item)
    return item
  })
}
function makeLayer(kind: string, name: string): Layer {
  return {
    name,
    kind,
    locked: false,
    visible: true,
    value: kind === TextKind ? name.slice(0, 48) : kind === ColorKind ? '#2563EB' : ''
  }
}
function defaults(): Collection {
  return {
    version: 1,
    scenes: [
      {
        name: 'Scene',
        isActive: true,
        layers: [makeLayer(DisplayKind, 'Display Capture')],
        display: null,
        title: ''
      }
    ]
  }
}
export class SceneCollection {
  private readonly data = shallowRef<Collection>(defaults())
  public readonly current = computed(() => active(this.data.value))
  public readonly video = computed(
    () => this.current.value.layers.find((l) => l.visible && isVideo(l))?.kind
  )
  public readonly display = computed({
    get: () => this.current.value.display ?? undefined,
    set: (id: number | undefined) => {
      this.edit((s) => {
        s.display = id ?? null
      })
    }
  })
  public readonly title = computed({
    get: () => this.current.value.title,
    set: (text: string) => {
      this.edit((s) => {
        s.title = text
      })
    }
  })
  public readonly overlay = computed(() => {
    const { layers, title } = this.current.value
    const text = layers.find((l) => l.kind === TextKind)
    const color = layers.find((l) => l.visible && l.kind === ColorKind)
    const image = layers.find((l) => l.visible && l.kind === ImageKind)?.value
    return {
      ...(image ? { image } : {}),
      text: text ? (text.visible ? text.value : '') : title,
      color: color?.value
    }
  })
  public constructor(private readonly storage?: StoragePort) {
    if (storage)
      this.data.value = readProfile(
        storage,
        sceneKey,
        (raw) => validate(JSON.parse(raw) as Collection),
        defaults(),
        true
      )
  }
  private switching = false
  private prepare(fn: (data: Collection) => void) {
    check(!this.switching, 'Scene switch in progress')
    const draft = structuredClone(this.data.value)
    fn(draft)
    validate(draft)
    if (this.storage)
      writeProfile(this.storage, sceneKey, this.data.value, draft, (value) => JSON.stringify(value))
    return draft
  }
  private change(fn: (data: Collection) => void) {
    this.data.value = this.prepare(fn)
  }

  public async switchLive(name: string, send: () => Promise<void>) {
    // Reserve storage before asking the renderer to change the live output.
    const draft = this.prepare((d) => {
      for (const scene of d.scenes) scene.isActive = scene.name === name
    })
    this.switching = true
    try {
      await send()
      this.data.value = draft
    } catch (error) {
      this.storage?.setItem(sceneKey, JSON.stringify(this.data.value))
      throw error
    } finally {
      this.switching = false
    }
  }

  private edit(fn: (s: Scene) => void) {
    this.change((d) => {
      fn(active(d))
    })
  }
  public list() {
    return this.data.value.scenes.map(({ name, isActive }) => ({ name, isActive }))
  }
  public scene(name: string) {
    const scene = this.data.value.scenes.find((s) => s.name === name)
    check(scene, 'Scene missing')
    return scene
  }
  public create(name: string) {
    this.change((d) =>
      d.scenes.push({ name, isActive: false, layers: [], display: null, title: '' })
    )
  }
  public transition() {
    const raw = this.storage?.getItem('streamstudio.transition.v1')
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { kind: string; durationMs: number }
        if (validTransition(parsed.kind, parsed.durationMs)) return parsed
      } catch {
        /* Ignore an unreadable transition preference. */
      }
    }
    return { kind: 'cut', durationMs: 300 }
  }
  public setTransition(kind: string, durationMs: number) {
    check(validTransition(kind, durationMs), 'Invalid transition')
    this.storage?.setItem('streamstudio.transition.v1', JSON.stringify({ kind, durationMs }))
  }
  public activate(name: string) {
    this.change((d) => {
      for (const scene of d.scenes) scene.isActive = scene.name === name
    })
  }
  public remove(name: string) {
    this.change((d) => {
      const i = d.scenes.findIndex((s) => s.name === name)
      check(i >= 0 && d.scenes.length > 1, 'Keep at least one scene')
      if (d.scenes.splice(i, 1)[0]?.isActive && d.scenes[0]) d.scenes[0].isActive = true
    })
  }
  public rename(name: string, newName: string) {
    this.change((d) => {
      const scene = d.scenes.find((s) => s.name === name)
      check(scene)
      scene.name = newName
    })
  }
  public order(names: string[]) {
    this.change((d) => {
      d.scenes = ordered(d.scenes, names)
    })
  }
  public orderLayers(names: string[]) {
    this.edit((s) => {
      s.layers = ordered(s.layers, names)
    })
  }
  public add(kind: string, name: string) {
    this.edit((s) => {
      const layer = makeLayer(kind, name)
      if (isVideo(layer)) for (const item of s.layers) if (isVideo(item)) item.visible = false
      if (kind === MovieKind && s.layers.some((l) => l.visible))
        layer.rect = { x: 16, y: 16, width: 960, height: 540 }
      s.layers.unshift(layer)
    })
  }
  public update(
    name: string,
    patch: Partial<Pick<Layer, 'name' | 'locked' | 'visible' | 'value' | 'volume'>>
  ) {
    this.edit((s) => {
      const layer = s.layers.find((l) => l.name === name)
      check(layer, 'Source missing')
      if (layer.locked && (patch.value !== undefined || patch.volume !== undefined))
        throw new Error('Unlock this source first.')
      if (patch.visible && isVideo(layer))
        for (const other of s.layers) if (isVideo(other)) other.visible = false
      Object.assign(layer, patch)
    })
  }
  public transform(name: string, effects: Partial<Effects>) {
    this.edit((s) => {
      const layer = s.layers.find((l) => l.name === name)
      check(layer, 'Source missing')
      check(!layer.locked, 'Unlock this source first.')
      layer.effects = { ...effects }
    })
  }
  public geometry(name: string, { x, y, width, height }: Rect) {
    this.edit((s) => {
      const layer = s.layers.find((l) => l.name === name)
      check(layer, 'Source missing')
      check(!layer.locked, 'Unlock this source first.')
      layer.rect = { x, y, width, height }
    })
  }
  public removeLayer(name: string) {
    this.edit((s) => {
      s.layers = s.layers.filter((l) => l.name !== name)
    })
  }
  public properties(name: string) {
    const item = this.current.value.layers.find((l) => l.name === name)
    check(item, 'Source missing')
    const definitions: PropertyDefinition[] = []
    if (!isVideo(item)) {
      const camera = item.kind === CameraKind
      const movie = item.kind === MovieKind
      const color = item.kind === ColorKind
      const image = item.kind === ImageKind
      definitions.push({
        key: 'value',
        label: camera
          ? 'Camera'
          : movie
            ? 'Video file'
            : image
              ? 'Lower third logo'
              : color
                ? 'Lower third background'
                : 'Lower third text',
        type: camera ? 'List' : movie || image ? 'Path' : color ? 'Color' : 'Text',
        group: 'Source',
        description: camera
          ? 'Starts with preview or recording'
          : movie
            ? 'MP4, MOV or M4V · looping video and audio'
            : image
              ? 'PNG, JPEG or WebP · 40 × 40 px'
              : color
                ? '384 × 48 px'
                : 'Up to 48 characters',
        min: 0,
        max: 48,
        step: 1,
        suffix: '',
        options: [],
        allowCustomValue: false,
        defaultValue: makeLayer(item.kind, item.name).value,
        showWhenKey: '',
        showWhenValue: null,
        hidden: false,
        disabled: item.locked
      })
    }
    const file = definitions[0]
    if (item.kind === MovieKind && file) {
      definitions.push({
        ...file,
        key: 'volume',
        type: 'Int',
        label: 'Recording volume',
        description: 'Mix the audio track into recordings. Set to 0 to mute.',
        min: 0,
        max: 200,
        step: 1,
        suffix: '%',
        defaultValue: 100
      })
    }
    return {
      kind: item.kind,
      values: {
        value: item.value,
        ...(item.kind === MovieKind ? { volume: item.volume ?? 100 } : {})
      },
      definitions
    }
  }
  public setProperties(name: string, values: JsonValue) {
    check(values && typeof values === 'object' && !Array.isArray(values))
    const { value, volume } = values
    check(value === undefined || typeof value === 'string')
    check(volume === undefined || typeof volume === 'number')
    check(value !== undefined || volume !== undefined)
    this.update(name, {
      ...(value !== undefined ? { value } : {}),
      ...(volume !== undefined ? { volume } : {})
    })
    return { values: this.properties(name).values }
  }
}

function validTransition(kind: string, ms: number) {
  return (
    ['cut', 'fade', 'slide', 'swipe'].includes(kind) &&
    Number.isInteger(ms) &&
    ms >= 50 &&
    ms <= 5000
  )
}
