<script setup lang="ts">
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Radio,
  Rocket,
  Trash2,
  Wand2
} from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { DirectoryCheck, InstallerState, InstallProgress } from '@Common/InstallerContract'
import BrandPanel from './Components/BrandPanel.vue'
import WindowControls from './Components/WindowControls.vue'

type Screen = 'welcome' | 'options' | 'working' | 'done' | 'error' | 'confirm'

const state = ref<InstallerState | null>(null)
const screen = ref<Screen>('welcome')
const dir = ref('')
const check = ref<DirectoryCheck>({ ok: true, resolved: '', message: '' })
const desktopShortcut = ref(true)
const startMenuShortcut = ref(true)
const launchAfter = ref(true)
const removeUserData = ref(false)
const progress = ref<InstallProgress>({ phase: 'preparing', fraction: 0, detail: '' })
const errorMessage = ref('')
const removing = ref(false)
let unsubscribe: (() => void) | null = null
let checkTimer: ReturnType<typeof setTimeout> | null = null

const uninstalling = computed(() => state.value?.mode === 'uninstall')
const steps = computed(() =>
  uninstalling.value
    ? ['Confirm', 'Removing', 'Finished']
    : ['Welcome', 'Options', 'Installing', 'Finished']
)
const currentStep = computed(() => {
  if (uninstalling.value) {
    return screen.value === 'confirm' ? 0 : screen.value === 'working' ? 1 : 2
  }
  if (screen.value === 'welcome') {
    return 0
  }
  if (screen.value === 'options') {
    return 1
  }
  return screen.value === 'working' ? 2 : 3
})
const percent = computed(() => Math.round(progress.value.fraction * 100))
const busy = computed(() => screen.value === 'working')

function validate(): void {
  if (checkTimer !== null) {
    clearTimeout(checkTimer)
  }
  checkTimer = setTimeout(() => {
    void window.installer.checkDirectory(dir.value).then((result) => {
      check.value = result
    })
  }, 150)
}

watch(dir, validate)

async function browse(): Promise<void> {
  const chosen = await window.installer.chooseDirectory(dir.value)
  if (chosen !== null) {
    dir.value = chosen
  }
}

async function install(): Promise<void> {
  if (!check.value.ok) {
    return
  }
  errorMessage.value = ''
  progress.value = { phase: 'preparing', fraction: 0, detail: 'Getting ready' }
  screen.value = 'working'
  try {
    await window.installer.install({
      dir: check.value.resolved,
      desktopShortcut: desktopShortcut.value,
      startMenuShortcut: startMenuShortcut.value,
      launchAfter: launchAfter.value
    })
    screen.value = 'done'
  } catch (error) {
    errorMessage.value = progress.value.detail !== '' ? progress.value.detail : String(error)
    screen.value = 'error'
  }
}

async function uninstall(): Promise<void> {
  errorMessage.value = ''
  progress.value = { phase: 'removing', fraction: 0, detail: 'Getting ready' }
  removing.value = true
  screen.value = 'working'
  try {
    await window.installer.uninstall({ removeUserData: removeUserData.value })
    screen.value = 'done'
  } catch (error) {
    errorMessage.value = progress.value.detail !== '' ? progress.value.detail : String(error)
    screen.value = 'error'
  } finally {
    removing.value = false
  }
}

async function finish(): Promise<void> {
  if (!uninstalling.value && launchAfter.value && screen.value === 'done') {
    await window.installer.launch()
  }
  await window.installer.closeWindow()
}

function closeWindow(): void {
  void window.installer.closeWindow()
}

function startUninstallFromSetup(): void {
  if (state.value !== null) {
    state.value = { ...state.value, mode: 'uninstall' }
  }
  screen.value = 'confirm'
}

onMounted(async () => {
  unsubscribe = window.installer.onProgress((next) => {
    progress.value = next
  })
  const loaded = await window.installer.getState()
  state.value = loaded
  dir.value = loaded.defaultDir
  screen.value = loaded.mode === 'uninstall' ? 'confirm' : 'welcome'
  validate()
})

onBeforeUnmount(() => {
  unsubscribe?.()
})
</script>

<template>
  <div v-if="state !== null" class="relative flex h-full">
    <BrandPanel :version="state.version" :steps="steps" :current="currentStep" />
    <WindowControls :can-close="!busy" />
    <main class="drag flex min-w-0 flex-1 flex-col px-9 pb-7 pt-12">
      <section
        v-if="screen === 'welcome'"
        :key="'welcome'"
        class="rise no-drag flex h-full flex-col"
      >
        <h1 class="text-[26px] font-bold leading-tight tracking-tight">
          {{ state.existing ? 'StreamStudio is installed' : 'Welcome to StreamStudio' }}
        </h1>
        <p class="mt-2 text-content-secondary">
          {{
            state.existing
              ? `Version ${state.existing.version || 'unknown'} is in ${state.existing.dir}.`
              : 'Stream to Twitch, YouTube and more at the same time, with one shared encode and settings tuned to your computer.'
          }}
        </p>
        <ul v-if="!state.existing" class="mt-5 flex flex-col gap-2.5 text-content-secondary">
          <li class="flex items-center gap-2.5">
            <Radio :size="16" class="text-primary" />Multistream with per-platform titles and
            categories
          </li>
          <li class="flex items-center gap-2.5">
            <Wand2 :size="16" class="text-primary" />Automatic settings from your hardware and
            internet speed
          </li>
          <li class="flex items-center gap-2.5">
            <Rocket :size="16" class="text-primary" />Smooth, low-CPU live preview
          </li>
        </ul>
        <p v-if="!state.payloadAvailable" class="mt-4 flex items-center gap-2 text-status-warning">
          <AlertTriangle :size="15" />This installer has no program files attached.
        </p>
        <div class="mt-auto flex items-center justify-between">
          <button
            v-if="state.existing"
            class="btn btn-ghost text-status-danger"
            @click="startUninstallFromSetup"
          >
            <Trash2 :size="15" class="mr-1.5" />Uninstall
          </button>
          <span v-else class="text-2xs text-content-muted">
            Needs about {{ Math.round(state.payloadMegabytes * 2.4) }} MB. No administrator rights
            required.
          </span>
          <button
            class="btn btn-primary"
            :disabled="!state.payloadAvailable"
            @click="screen = 'options'"
          >
            {{ state.existing ? 'Update or repair' : 'Get started' }}
          </button>
        </div>
      </section>

      <section
        v-else-if="screen === 'options'"
        :key="'options'"
        class="rise no-drag flex h-full flex-col"
      >
        <h1 class="text-[22px] font-bold tracking-tight">Where should it go?</h1>
        <label class="mt-5 text-2xs text-content-muted" for="dir">Install folder</label>
        <div class="mt-1.5 flex gap-2">
          <input id="dir" v-model="dir" class="field" spellcheck="false" />
          <button class="btn btn-ghost !bg-surface-field" aria-label="Browse" @click="browse">
            <FolderOpen :size="16" />
          </button>
        </div>
        <p
          class="mt-1.5 min-h-4 text-2xs"
          :class="check.ok ? 'text-content-muted' : 'text-status-danger'"
        >
          {{ check.ok ? 'Looks good.' : check.message }}
        </p>
        <div class="mt-3 flex flex-col gap-2.5">
          <label class="flex cursor-pointer items-center gap-2.5">
            <input
              v-model="desktopShortcut"
              type="checkbox"
              class="h-4 w-4 accent-[#53fc18]"
            />Desktop shortcut
          </label>
          <label class="flex cursor-pointer items-center gap-2.5">
            <input
              v-model="startMenuShortcut"
              type="checkbox"
              class="h-4 w-4 accent-[#53fc18]"
            />Start menu shortcut
          </label>
          <label class="flex cursor-pointer items-center gap-2.5">
            <input v-model="launchAfter" type="checkbox" class="h-4 w-4 accent-[#53fc18]" />Start
            StreamStudio when setup finishes
          </label>
        </div>
        <div class="mt-auto flex justify-between">
          <button class="btn btn-ghost" @click="screen = 'welcome'">Back</button>
          <button class="btn btn-primary" :disabled="!check.ok" @click="install">
            {{ state.existing ? 'Update' : 'Install' }}
          </button>
        </div>
      </section>

      <section
        v-else-if="screen === 'confirm'"
        :key="'confirm'"
        class="rise no-drag flex h-full flex-col"
      >
        <h1 class="text-[22px] font-bold tracking-tight">Remove StreamStudio?</h1>
        <p class="mt-2 text-content-secondary">
          The program, its shortcuts and its Windows entry will be removed from this computer.
        </p>
        <label class="mt-5 flex cursor-pointer items-start gap-2.5">
          <input v-model="removeUserData" type="checkbox" class="mt-0.5 h-4 w-4 accent-[#e5334f]" />
          <span>
            Also delete my settings, scenes and connected accounts (cannot be undone)
            <span class="block text-2xs text-content-muted"
              >Leave this off to keep them for a later reinstall.</span
            >
          </span>
        </label>
        <div class="mt-auto flex justify-between">
          <button class="btn btn-ghost" @click="closeWindow">Cancel</button>
          <button class="btn btn-danger" @click="uninstall">Uninstall</button>
        </div>
      </section>

      <section
        v-else-if="screen === 'working'"
        :key="'working'"
        class="rise no-drag flex h-full flex-col justify-center"
      >
        <h1 class="text-[22px] font-bold tracking-tight">
          {{ uninstalling ? 'Removing StreamStudio' : 'Installing StreamStudio' }}
        </h1>
        <p class="mt-1 truncate text-content-secondary">{{ progress.detail }}</p>
        <div class="mt-6 h-2 overflow-hidden rounded-full bg-surface-field">
          <div
            class="shimmer h-full rounded-full transition-[width] duration-200"
            :style="{ width: `${String(Math.max(percent, 3))}%` }"
          />
        </div>
        <div class="mt-2 text-right text-2xs tabular-nums text-content-muted">{{ percent }}%</div>
      </section>

      <section
        v-else-if="screen === 'done'"
        :key="'done'"
        class="rise no-drag flex h-full flex-col"
      >
        <CheckCircle2 :size="44" class="mt-4 text-primary" />
        <h1 class="mt-4 text-[24px] font-bold tracking-tight">
          {{ uninstalling ? 'StreamStudio was removed' : 'StreamStudio is ready' }}
        </h1>
        <p class="mt-2 text-content-secondary">
          {{
            uninstalling
              ? 'Thanks for trying it. You can install it again any time.'
              : 'Open it from the desktop or the Start menu. Connect Twitch or YouTube in Settings to go live without typing a stream key.'
          }}
        </p>
        <div class="mt-auto flex justify-end">
          <button class="btn btn-primary" @click="finish">
            {{ uninstalling || !launchAfter ? 'Close' : 'Start StreamStudio' }}
          </button>
        </div>
      </section>

      <section v-else :key="'error'" class="rise no-drag flex h-full flex-col">
        <AlertTriangle :size="40" class="mt-4 text-status-danger" />
        <h1 class="mt-4 text-[22px] font-bold tracking-tight">That did not work</h1>
        <p class="mt-2 text-content-secondary">{{ errorMessage }}</p>
        <div class="mt-auto flex justify-end gap-2">
          <button class="btn btn-ghost" @click="closeWindow">Close</button>
          <button class="btn btn-primary" @click="screen = uninstalling ? 'confirm' : 'options'">
            Try again
          </button>
        </div>
      </section>
    </main>
  </div>
</template>
