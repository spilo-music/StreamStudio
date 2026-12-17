<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { capture, channels, hasDisplay, publish } from '../Services/NativeStudio'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useUiStore } from '../Stores/UiStore'
import { useAudioStore } from '../Stores/AudioStore'
import { drawFrame, formatElapsed } from '../Services/CapturePreview'

interface Display {
  id: number
  width: number
  height: number
}
const displays = ref<Display[]>([])
const selected = capture.display
const title = ref('')
function titleBitmap(text: string) {
  if (!text.trim()) return null
  const bitmap = document.createElement('canvas')
  bitmap.width = 384
  bitmap.height = 48
  const ctx = bitmap.getContext('2d')
  if (!ctx) throw new Error('Title renderer unavailable')
  ctx.fillStyle = '#111827'
  ctx.fillRect(0, 0, 384, 48)
  ctx.fillStyle = '#34d399'
  ctx.fillRect(0, 0, 8, 48)
  ctx.font = '600 22px system-ui'
  ctx.fillStyle = 'white'
  ctx.textBaseline = 'middle'
  ctx.fillText(text.trim(), 20, 24, 352)
  const bytes = ctx.getImageData(0, 0, 384, 48).data
  for (let i = 0; i < bytes.length; i += 4) {
    const red = bytes[i] ?? 0
    bytes[i] = bytes[i + 2] ?? 0
    bytes[i + 2] = red
  }
  return Array.from(bytes)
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
    displays.value = await invoke<Display[]>('displays')
    selected.value = displays.value[0]?.id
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
    if (metal.value) {
      const { x, y, width, height } = canvas.value.getBoundingClientRect()
      try {
        const sent = await invoke<boolean>('gpu_frame', {
          bounds: { x, y, width, height, viewport: window.innerWidth }
        })
        if (token !== generation) return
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
        metal.value ? Math.max(0, 15 - (performance.now() - now)) : 80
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

async function start(record: boolean, probe = false) {
  busy.value = true
  error.value = ''
  saved.value = ''
  try {
    metal.value = true
    submitted = 0
    fallbackReason = ''
    if (!probe && !hasDisplay())
      throw new Error('Add a visible Display Capture to the active scene.')
    if (!probe && !selected.value) throw new Error('Choose a display first.')
    if (probe) await invoke('start_probe', { title: titleBitmap('StreamStudio · Metal') })
    else
      await invoke('start', {
        id: selected.value,
        title: titleBitmap(title.value),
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
    if (!selected.value) await refresh()
    if (!selected.value) return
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
    await pause(duration)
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
    <div class="flex min-h-0 w-full flex-1 items-center justify-center">
      <canvas v-if="active" ref="canvas" class="h-full w-full object-contain" />
      <div v-else class="flex flex-col items-center gap-2 text-xs text-content-secondary">
        <div class="flex items-center gap-2">
          <button :disabled="busy" class="rounded bg-surface-hover px-3 py-2" @click="refresh">
            {{ displays.length ? 'Refresh displays' : 'Find displays' }}
          </button>
          <select
            v-if="displays.length"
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
            v-if="selected"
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
        <input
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
    <div v-if="active" class="flex shrink-0 items-center gap-3 p-1 text-xs">
      {{ active === 'preview' ? 'Preview' : 'Recording' }} ·
      {{ metal ? 'Metal' : 'Canvas fallback' }} · {{ formatElapsed(elapsed) }}
      <button v-if="active === 'preview'" :disabled="busy" @click="stop">Stop preview</button>
    </div>
    <p v-if="error || saved" class="max-w-full truncate p-1 text-xs" :title="error || saved">
      {{ error || saved }}
    </p>
  </div>
</template>
