<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { Monitor, SlidersHorizontal, Video, Square, ScreenShare } from 'lucide-vue-next'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import WidgetCard from '../Components/Common/WidgetCard.vue'
import { drawFrame, formatElapsed } from '../Services/CapturePreview'

interface Display {
  id: number
  width: number
  height: number
}
const displays = ref<Display[]>([])
const selected = ref<number>()
const audio = ref(false)
const microphone = ref(false)
const systemGain = ref(100)
const micGain = ref(100)
const busy = ref(false)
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
    if (probe) await invoke('start_probe')
    else
      await invoke('start', {
        id: selected.value,
        record,
        audio: audio.value ? systemGain.value / 100 : null,
        microphone: microphone.value ? micGain.value / 100 : null
      })
    active.value = record ? 'recording' : 'preview'
    started = performance.now()
    elapsed.value = 0
    await nextTick()
    void preview(++generation)
  } catch (e) {
    error.value = String(e)
  } finally {
    busy.value = false
  }
}

async function stop() {
  generation++
  clearTimeout(timer)
  busy.value = true
  try {
    presented = await invoke<number>('clear_preview').catch(() => 0)
    saved.value = (await invoke<string | null>('stop')) ?? ''
  } catch (e) {
    error.value = [error.value, String(e)].filter(Boolean).join(' · ')
  } finally {
    active.value = null
    busy.value = false
  }
}

onMounted(async () => {
  await stop()
  const duration = await invoke<number>('live_probe')
  if (!duration) return
  const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))
  await pause(900)
  await start(true, true)
  if (active.value) {
    const token = generation
    await pause(duration)
    if (token === generation) await stop()
  }
  await invoke('probe_done', {
    frames: submitted,
    presented,
    success: !error.value && !fallbackReason,
    message: [fallbackReason, error.value, saved.value].filter(Boolean).join(' ')
  })
})
onBeforeUnmount(() => {
  generation++
  clearTimeout(timer)
})
</script>
<template>
  <main class="flex h-full flex-col gap-3 p-4">
    <header class="flex items-center gap-3 py-1">
      <Video class="text-primary" :size="22" />
      <h1 class="text-base font-semibold">StreamStudio</h1>
      <span class="text-content-muted">2.0 · macOS</span>
      <span class="ml-auto flex items-center gap-2" role="status">
        <span
          class="h-2 w-2 rounded-full"
          :class="
            active === 'recording' ? 'bg-status-live' : active ? 'bg-primary' : 'bg-content-muted'
          "
        />
        {{
          busy
            ? calibrating
              ? 'Encoding test clip…'
              : 'Working…'
            : active === 'recording'
              ? 'Recording'
              : active
                ? 'Preview only'
                : 'Idle'
        }}
        <span v-if="active" class="text-content-secondary">{{
          metal ? 'Metal' : 'Canvas fallback'
        }}</span>
        <span v-if="active" class="font-mono tabular-nums">{{ formatElapsed(elapsed) }}</span>
      </span>
    </header>
    <div class="grid min-h-0 flex-1 grid-cols-[1fr_272px] gap-3">
      <WidgetCard title="Preview" :icon="Monitor">
        <div class="flex min-h-0 flex-1 items-center justify-center bg-surface-preview">
          <canvas v-if="active" ref="canvas" class="h-full w-full object-contain" />
          <div v-else class="flex flex-col items-center gap-3 text-content-secondary">
            <ScreenShare :size="40" :stroke-width="1.25" class="text-content-muted" />
            {{ selected ? 'Start preview or record this display' : 'Select a display to begin' }}
          </div>
        </div>
      </WidgetCard>
      <WidgetCard title="Capture" :icon="SlidersHorizontal">
        <div class="flex flex-1 flex-col gap-4 overflow-auto p-4">
          <fieldset :disabled="busy || !!active" class="flex flex-col gap-4 disabled:opacity-60">
            <button class="rounded-md bg-surface-hover p-2" @click="refresh">
              {{ displays.length ? 'Refresh displays' : 'Find displays' }}
            </button>
            <select
              v-if="displays.length"
              v-model="selected"
              aria-label="Display"
              class="rounded-md bg-surface-field p-2"
            >
              <option v-for="(d, i) in displays" :key="d.id" :value="d.id">
                Display {{ i + 1 }} · {{ d.width }} × {{ d.height }}
              </option>
            </select>
            <p class="text-xs leading-5 text-content-muted">
              Allow screen recording in macOS Privacy &amp; Security. Preview is silent.
            </p>
            <label class="flex gap-2"
              ><input v-model="audio" type="checkbox" class="accent-primary" />Record system
              audio</label
            >
            <label v-if="audio" class="grid gap-1"
              >System level · {{ systemGain }}%
              <input
                v-model.number="systemGain"
                type="range"
                min="0"
                max="200"
                class="w-full accent-primary"
              />
            </label>
            <label class="flex gap-2"
              ><input v-model="microphone" type="checkbox" class="accent-primary" />Record
              microphone</label
            >
            <label v-if="microphone" class="grid gap-1"
              >Microphone level · {{ micGain }}%
              <input
                v-model.number="micGain"
                type="range"
                min="0"
                max="200"
                class="w-full accent-primary"
              />
            </label>
          </fieldset>
          <div v-if="!active" class="rounded-md bg-surface-raised p-3">
            <button
              class="w-full rounded-md bg-surface-hover p-2 font-semibold disabled:opacity-40"
              :disabled="busy"
              @click="calibrate"
            >
              Create test clip
            </button>
            <p class="mt-2 text-xs leading-5 text-content-secondary">
              2 s · 1080p60 · H.264 + AAC<br />Color bars and tone only. No screen or microphone
              access.
            </p>
          </div>
          <div class="mt-auto flex flex-col gap-2">
            <p class="pb-2 text-xs leading-5 text-content-secondary">
              H.264 · MP4 · 60 FPS target<br />Movies / StreamStudio
            </p>
            <button
              v-if="active"
              :disabled="busy"
              class="flex items-center justify-center gap-2 rounded-md bg-status-danger p-3 font-semibold"
              @click="stop"
            >
              <Square :size="14" />Stop {{ active }}
            </button>
            <template v-else>
              <button
                :disabled="busy || !selected"
                class="rounded-md bg-surface-hover p-3 disabled:opacity-40"
                @click="start(false)"
              >
                Start preview
              </button>
              <button
                :disabled="busy || !selected"
                class="rounded-md bg-primary p-3 font-semibold text-black disabled:opacity-40"
                @click="start(true)"
              >
                Start recording
              </button>
            </template>
          </div>
        </div>
      </WidgetCard>
    </div>
    <p v-if="error" role="alert" class="select-text break-all text-status-warning">{{ error }}</p>
    <p v-if="saved" class="select-text break-all">Saved to {{ saved }}</p>
  </main>
</template>
