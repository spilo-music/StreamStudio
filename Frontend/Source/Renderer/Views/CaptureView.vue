<script setup lang="ts">
import LayerControls from '../Components/Layout/LayerControls.vue'
import PreviewOverlay from '../Components/Layout/PreviewOverlay.vue'
import { sceneLayers } from '../Services/SceneLayers'
import { invoke } from '@tauri-apps/api/core'
import { capture, channels, collection, publish } from '../Services/NativeStudio'
import {
  WindowKind,
  MovieKind,
  TextKind,
  ColorKind,
  ImageKind,
  SceneCollection,
  sceneKey
} from '../Services/SceneCollection'
import { computed, watch, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useUiStore } from '../Stores/UiStore'
import { useAudioStore } from '../Stores/AudioStore'
import { drawFrame, formatElapsed } from '../Services/CapturePreview'

interface Display {
  id: number
  width: number
  height: number
}
const displays = ref<Display[]>([])
interface Choice {
  id: number
  pid: number
  label: string
}
const choices = ref<Choice[]>([])
const picked = ref<Choice>()
const isWindow = computed(() => collection.video.value === WindowKind)
const hasVideo = computed(() => collection.video.value !== undefined)
const selected = capture.display
const hasLayers = computed(() => collection.current.value.layers.some((l) => l.visible))
const ready = computed(() =>
  !hasVideo.value ? hasLayers.value : isWindow.value ? !!picked.value : !!selected.value
)
const title = collection.title
const textLayer = computed(() => collection.current.value.layers.find((l) => l.kind === TextKind))
watch(
  () => [collection.current.value.name, collection.video.value] as const,
  ([name, kind], [old, prev]) => {
    if (name !== old || kind !== prev) {
      choices.value = []
      picked.value = undefined
    }
  }
)
async function titleBitmap({
  text,
  color,
  image
}: {
  text: string
  color: string | undefined
  image?: string
}) {
  if (!text.trim() && !color && !image) return null
  const bitmap = document.createElement('canvas')
  bitmap.width = 384
  bitmap.height = 48
  const ctx = bitmap.getContext('2d')
  if (!ctx) throw new Error('Title renderer unavailable')
  ctx.fillStyle = color ?? '#111827'
  ctx.fillRect(0, 0, 384, 48)
  ctx.fillStyle = '#34d399'
  ctx.fillRect(0, 0, 8, 48)
  ctx.font = '600 22px system-ui'
  ctx.fillStyle = 'white'
  ctx.textBaseline = 'middle'
  if (image) {
    const img = new Image()
    img.src = image
    await img.decode()
    ctx.drawImage(img, 16, 4, 40, 40)
  }
  ctx.fillText(text.trim(), image ? 66 : 20, 24, image ? 306 : 352)
  const bytes = ctx.getImageData(0, 0, 384, 48).data
  for (let i = 0; i < bytes.length; i += 4) {
    const red = bytes[i] ?? 0
    bytes[i] = bytes[i + 2] ?? 0
    bytes[i + 2] = red
  }
  return Array.from(bytes)
}
// Exercise persistence using a separate test key. Never edit the user's collection.
function probeOverlay() {
  const key = sceneKey + '.probe'
  const storage = {
    getItem: () => localStorage.getItem(key),
    setItem: (_: string, value: string) => {
      localStorage.setItem(key, value)
    }
  }
  localStorage.removeItem(key)
  try {
    const scene = new SceneCollection(storage)
    scene.add(TextKind, 'StreamStudio · Metal')
    scene.add(ColorKind, 'Color')
    scene.setProperties('Color', { value: '#111827' })
    const logo = document.createElement('canvas')
    logo.width = logo.height = 40
    const ctx = logo.getContext('2d')
    if (!ctx) throw new Error('Missing canvas')
    ctx.fillStyle = '#34d399'
    ctx.fillRect(6, 6, 28, 28)
    scene.add(ImageKind, 'Logo')
    scene.setProperties('Logo', { value: logo.toDataURL() })
    return new SceneCollection(storage).overlay.value
  } finally {
    localStorage.removeItem(key)
  }
}
const busy = capture.busy
const ui = useUiStore()
const audio = useAudioStore()
let meterTimer = 0
let readings = 0
let hidden = false
async function meters(token: number) {
  try {
    const levels = await invoke<[number, number][]>('audio_levels')
    if (token !== generation) return
    if (levels.some(([peak]) => peak > -90)) readings++
    publish('Audio.LevelsUpdated', {
      levels: channels.map((c, i) => ({
        name: c.name,
        peakDb: levels[i]?.[0] ?? -100,
        rmsDb: levels[i]?.[1] ?? -100
      }))
    })
  } catch (e) {
    if (token === generation) ui.reportError(e)
  }
  if (token === generation) meterTimer = window.setTimeout(() => void meters(token), 50)
}
const active = ref<'preview' | 'recording' | null>(null)
const error = ref('')
const saved = ref('')
const canvas = ref<HTMLCanvasElement>()
const calibrating = ref(false)
const elapsed = ref(0)
const metal = ref(true)
const editing = ref(false)
function isEditing() {
  return editing.value
}
async function toggleLayout() {
  editing.value = !editing.value
  if (isEditing()) await invoke('clear_preview')
}
let submitted = 0
let presented = 0
let fallbackReason = ''
let started = 0
let timer = 0
let generation = 0

async function refresh() {
  busy.value = true
  error.value = ''
  try {
    if (isWindow.value) {
      picked.value = undefined
      choices.value = await invoke<Choice[]>('capture_windows')
      if (!choices.value.length) error.value = 'No eligible window available.'
      return
    }
    displays.value = await invoke<Display[]>('displays')
    if (!displays.value.some((d) => d.id === selected.value)) selected.value = displays.value[0]?.id
    if (!selected.value) error.value = 'No display available.'
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

async function preview(token: number) {
  try {
    if (token !== generation || !canvas.value) return
    const now = performance.now()
    if (now - started - elapsed.value >= 200) elapsed.value = now - started
    if (ui.dialog !== null) {
      if (!hidden) {
        hidden = true
        await invoke('clear_preview')
      }
      if (token === generation) timer = window.setTimeout(() => void preview(token), 100)
      return
    }
    hidden = false
    if (metal.value && !editing.value) {
      const { x, y, width, height } = canvas.value.getBoundingClientRect()
      try {
        const sent = await invoke<boolean>('gpu_frame', {
          bounds: { x, y, width, height, viewport: window.innerWidth }
        })
        if (token !== generation) return
        if (isEditing()) await invoke('clear_preview')
        if (sent) submitted++
      } catch (e) {
        if (token !== generation) return
        if (!String(e).startsWith('GPU:')) throw e
        fallbackReason = String(e)
        metal.value = false
        await invoke('clear_preview')
      }
    } else {
      const frame = await invoke<ArrayBuffer>('frame')
      if (token !== generation) return
      if (frame.byteLength) drawFrame(canvas.value, frame)
    }
    if (token === generation)
      timer = window.setTimeout(
        () => void preview(token),
        editing.value ? 33 : metal.value ? Math.max(0, 15 - (performance.now() - now)) : 80
      )
  } catch (e) {
    if (token === generation) {
      error.value = String(e)
      await stop()
    }
  }
}

async function calibrate() {
  busy.value = true
  calibrating.value = true
  error.value = ''
  saved.value = ''
  try {
    saved.value = await invoke<string>('calibration_clip')
  } catch (e) {
    error.value = String(e)
  } finally {
    calibrating.value = false
    busy.value = false
  }
}

let layerTest = false
async function start(record: boolean, probe = false) {
  busy.value = true
  error.value = ''
  saved.value = ''
  try {
    editing.value = false
    metal.value = true
    submitted = 0
    fallbackReason = ''
    if (!probe && !ready.value) throw new Error('Choose a visible display or window first.')
    const fixture = probe ? await invoke<string | null>('layer_fixture') : null
    if (fixture) {
      layerTest = true
      const scene = new SceneCollection()
      scene.removeLayer('Display Capture')
      for (const name of ['Base', 'Inset']) {
        scene.add(MovieKind, name)
        scene.update(name, { value: fixture, volume: 50 })
      }
      scene.geometry('Inset', { x: 0, y: 0, width: 480, height: 270 })
      scene.add(ColorKind, 'Background')
      scene.add(TextKind, 'Studio Layers')
      await invoke('start', {
        record: true,
        target: { kind: 'Studio' },
        layers: sceneLayers(scene.current.value),
        gains: [null, null],
        delays: [0, 0]
      })
    } else if (probe) await invoke('start_probe', { title: await titleBitmap(probeOverlay()) })
    else
      await invoke('start', {
        target: !hasVideo.value
          ? { kind: 'Studio' }
          : isWindow.value
            ? { kind: 'Window', id: picked.value?.id, pid: picked.value?.pid }
            : { kind: 'Display', id: selected.value },
        layers: sceneLayers(collection.current.value),
        record,
        gains: channels.map((c) => (c.muted ? null : c.volume)),
        delays: channels.map((c) => c.syncOffsetMs)
      })
    active.value = record ? 'recording' : 'preview'
    capture.active.value = true
    capture.recording.value = record
    capture.enabled = new Set(channels.filter((c) => !c.muted).map((c) => c.name))
    started = performance.now()
    elapsed.value = 0
    await nextTick()
    void preview(++generation)
    if (record) void meters(generation)
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

async function stop() {
  generation++
  clearTimeout(timer)
  clearTimeout(meterTimer)
  busy.value = true
  try {
    presented = await invoke<number>('clear_preview').catch(() => 0)
    saved.value = (await invoke<string | null>('stop')) ?? ''
  } catch (e) {
    error.value = [error.value, String(e)].filter(Boolean).join(' · ')
  } finally {
    capture.active.value = false
    capture.recording.value = false
    audio.clearLevels()
    active.value = null
    busy.value = false
  }
}

onMounted(async () => {
  capture.start = async () => {
    if (busy.value || capture.recording.value) return
    if (active.value) await stop()
    if (!hasLayers.value) {
      error.value = 'Add a visible source.'
      return
    }
    if (!ready.value) {
      await refresh()
      if (isWindow.value || !selected.value) return
    }
    await start(true)
  }
  capture.stop = stop
  await stop()
  const duration = await invoke<number>('live_probe')
  if (!duration) return
  const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))
  await pause(600)
  ui.openDialog('Settings')
  await pause(300)
  const settingsReady = document.querySelectorAll('[role="dialog"] nav button').length === 7
  ui.closeDialog()
  await pause(350)
  if (
    document.querySelectorAll('.studio-grid .widget-card').length !== 4 ||
    !settingsReady ||
    audio.channels.length !== 2
  ) {
    error.value = 'Studio panels, settings or mixer missing'
  } else await start(true, true)
  if (active.value) {
    const token = generation
    if (layerTest) {
      await pause(1500)
      await toggleLayout()
      await pause(500)
      await invoke('move_layer', {
        name: 'Inset',
        rect: { x: 960, y: 540, width: 960, height: 540 }
      })
      await pause(500)
      await toggleLayout()
      await pause(750)
      await invoke('move_layer', {
        name: 'Inset',
        rect: { x: 1050, y: 300, width: 600, height: 600 },
        effects: { rotation: 90, left: 50, right: 0, top: 0, bottom: 0, opacity: 65 }
      })
      await pause(duration - 3250)
    } else await pause(duration)
    if (token === generation) await stop()
  }
  await invoke('probe_done', {
    frames: submitted,
    presented,
    success: !error.value && !fallbackReason,
    readings,
    message: [fallbackReason, error.value, saved.value].filter(Boolean).join(' ')
  })
})
onBeforeUnmount(() => {
  generation++
  clearTimeout(timer)
  clearTimeout(meterTimer)
})
</script>
<template>
  <div class="flex min-h-0 flex-1 flex-col items-center bg-surface-preview">
    <div class="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
      <PreviewOverlay v-if="active && editing" :fit="true" />
      <canvas v-if="active" ref="canvas" class="h-full w-full object-contain" />
      <div v-else class="flex flex-col items-center gap-2 text-xs text-content-secondary">
        <div class="flex items-center gap-2">
          <span v-if="!hasVideo">{{ hasLayers ? 'Studio scene' : 'Add a visible source' }}</span>
          <button
            v-else
            :disabled="busy"
            class="rounded bg-surface-hover px-3 py-2"
            @click="refresh"
          >
            <template v-if="isWindow">Find windows</template>
            <template v-else>
              {{ displays.length ? 'Refresh displays' : 'Find displays' }}</template
            >
          </button>
          <select
            v-if="isWindow && choices.length"
            v-model="picked"
            aria-label="Window"
            :disabled="busy"
            class="max-w-72 rounded bg-surface-field p-2"
          >
            <option :value="undefined" disabled>Select window</option>
            <option v-for="item in choices" :key="item.id" :value="item">{{ item.label }}</option>
          </select>
          <select
            v-if="!isWindow && hasVideo && displays.length"
            v-model="selected"
            :disabled="busy"
            class="rounded bg-surface-field p-2"
            aria-label="Display"
          >
            <option v-for="(d, i) in displays" :key="d.id" :value="d.id">
              Display {{ i + 1 }} · {{ d.width }} × {{ d.height }}
            </option>
          </select>
          <button
            v-if="ready"
            :disabled="busy"
            class="rounded bg-surface-hover px-3 py-2"
            @click="start(false)"
          >
            Preview
          </button>
          <button :disabled="busy" class="rounded bg-surface-hover px-3 py-2" @click="calibrate">
            {{ calibrating ? 'Encoding…' : 'Create test clip' }}
          </button>
        </div>
        <button v-if="textLayer" :disabled="busy" @click="ui.openSourceProperties(textLayer.name)">
          Edit text · {{ textLayer.name }}
        </button>
        <input
          v-else
          v-model="title"
          type="text"
          maxlength="48"
          :disabled="busy"
          class="w-72 rounded bg-surface-field px-3 py-1 text-content-primary"
          aria-label="Lower third"
          placeholder="Lower third · optional title"
        />
        <span>H.264 · 60 FPS · Movies/StreamStudio · Unmute inputs before recording</span>
      </div>
    </div>
    <LayerControls v-if="active && editing && !layerTest" />
    <div v-if="active" class="flex shrink-0 items-center gap-3 p-1 text-xs">
      {{ active === 'preview' ? 'Preview' : 'Recording' }} ·
      <button class="rounded bg-surface-hover px-2 py-1" @click="toggleLayout">
        {{ editing ? 'Done' : 'Edit layout' }}
      </button>
      {{ editing ? 'Shift · stretch / Option · unsnap' : metal ? 'Metal' : 'Canvas fallback' }} ·
      {{ formatElapsed(elapsed) }}
      <button v-if="active === 'preview'" :disabled="busy" @click="stop">Stop preview</button>
    </div>
    <p v-if="error || saved" class="max-w-full truncate p-1 text-xs" :title="error || saved">
      {{ error || saved }}
    </p>
  </div>
</template>
