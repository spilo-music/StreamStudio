<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import SettingsSection from './SettingsSection.vue'
import { useSettingsStore } from '../../Stores/SettingsStore'
import { useUiStore } from '../../Stores/UiStore'
import { capture, collection, filters } from '../../Services/NativeStudio'
import {
  exportStudio,
  parseStudio,
  installStudio,
  deviceChoices,
  pairDevices,
  type LocalDevices
} from '../../Services/StudioProfile'

const settings = useSettingsStore()
const ui = useUiStore()
const pending = shallowRef<ReturnType<typeof parseStudio> | null>(null)
const busy = ref(false)
const active = computed(() => capture.active.value || capture.busy.value || capture.encoding.value)
const blocked = computed(() => busy.value || active.value)
const choices = ref<ReturnType<typeof deviceChoices>>([])
const devices = shallowRef<LocalDevices>({ cameras: [], displays: [] })
const message = ref('')

async function findDevices(applying = false) {
  const needed = choices.value.filter((c) => !applying || c.id !== null)
  const warnings: string[] = []
  const [displays, cameras] = await Promise.all([
    needed.some((c) => !c.camera)
      ? invoke<LocalDevices['displays']>('displays').catch(() => {
          warnings.push('Could not list displays. Check Screen Recording permission.')
          return []
        })
      : [],
    needed.some((c) => c.camera)
      ? invoke<LocalDevices['cameras']>('cameras').catch(() => {
          warnings.push('Could not list cameras.')
          return []
        })
      : []
  ])
  if (!applying && !warnings.length) {
    if (needed.some((c) => !c.camera) && !displays.length) warnings.push('No displays found.')
    if (needed.some((c) => c.camera) && !cameras.length) warnings.push('No cameras found.')
  }
  message.value = warnings.join(' ')
  return { displays, cameras }
}
async function refreshDevices() {
  if (blocked.value) return
  busy.value = true
  try {
    const found = await findDevices()
    devices.value = found
    for (const choice of choices.value) {
      const available = choice.camera ? found.cameras : found.displays
      if (!available.some((d) => d.id === choice.id)) choice.id = null
    }
  } finally {
    busy.value = false
  }
}

async function transfer(save: boolean) {
  if (blocked.value) return
  busy.value = true
  try {
    if (save) {
      const data = exportStudio(settings.snapshot(), collection, filters)
      if (await invoke<boolean>('export_profile', { data })) ui.notify('Profile exported.', 'info')
    } else {
      const data = await invoke<string | null>('import_profile')
      if (data !== null) {
        const profile = parseStudio(data)
        choices.value = deviceChoices(profile.collection)
        devices.value = { cameras: [], displays: [] }
        message.value = ''
        pending.value = profile
      }
    }
  } catch (error) {
    ui.reportError(error)
  } finally {
    busy.value = false
  }
}
async function apply() {
  const profile = pending.value
  if (!profile || blocked.value) return
  busy.value = true
  try {
    const available = await findDevices(true)
    if (pending.value !== profile || active.value) return
    const paired = pairDevices(profile.collection, choices.value, available)
    installStudio(localStorage, { ...profile, collection: paired })
    window.location.reload()
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <SettingsSection title="Studio profile">
    <p class="text-2xs text-content-secondary">
      Export saved settings, scenes, transitions and voice filters. Includes local media paths and
      embedded images. Device IDs, stream keys and custom server addresses are excluded.
    </p>
    <div class="flex gap-2 py-2">
      <Button
        label="Export profile"
        size="small"
        severity="secondary"
        :disabled="blocked"
        @click="transfer(true)"
      />
      <Button
        label="Import profile"
        size="small"
        severity="secondary"
        :disabled="blocked"
        @click="transfer(false)"
      />
      <span v-if="blocked" class="text-2xs">Stop preview and outputs first.</span>
    </div>
  </SettingsSection>
  <Dialog
    v-if="pending"
    visible
    modal
    header="Replace studio profile?"
    :style="{ width: '34rem', maxWidth: '94vw' }"
    @update:visible="pending = null"
  >
    <p>
      Import {{ pending.collection.scenes.length }} scenes at
      {{ pending.settings.video.outputResolution }} and {{ pending.settings.video.fps }} FPS. Only
      import trusted files. Profiles can reference local media and change shortcuts.
    </p>
    <p class="mt-3">
      This replaces saved settings, scenes, transitions and filters, discards unsaved edits and
      reloads the studio. Re-enter stream keys and custom addresses afterwards.
    </p>
    <section v-if="choices.length" class="mt-4 border-t border-white/10 pt-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-medium">Local devices</h3>
        <Button
          label="Refresh devices"
          size="small"
          severity="secondary"
          :disabled="blocked"
          @click="refreshDevices"
        />
      </div>
      <p class="my-2 text-xs text-content-secondary">
        Refresh to list devices on this Mac, or choose them after import. Select windows in Preview.
        Your local microphone settings stay on this Mac.
      </p>
      <label
        v-for="(choice, i) in choices"
        :key="i"
        class="grid grid-cols-2 items-center gap-2 py-1 text-xs"
      >
        <span class="break-words">{{ choice.scene }} / {{ choice.source }}</span>
        <select
          v-model="choice.id"
          :disabled="blocked"
          class="min-w-0 rounded bg-surface-field p-2"
        >
          <option :value="null">
            {{ choice.camera ? 'Choose camera later' : 'Choose display later' }}
          </option>
          <template v-if="choice.camera">
            <option v-for="(camera, index) in devices.cameras" :key="camera.id" :value="camera.id">
              {{ index + 1 }} · {{ camera.name }}
            </option>
          </template>
          <template v-else>
            <option
              v-for="(display, index) in devices.displays"
              :key="display.id"
              :value="display.id"
            >
              Display {{ index + 1 }} · {{ display.width }} × {{ display.height }}
            </option>
          </template>
        </select>
      </label>
    </section>
    <p v-if="message" role="alert" class="mt-2 text-xs text-amber-400">{{ message }}</p>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="pending = null" />
      <Button label="Import and reload" :disabled="blocked" @click="apply" />
    </template>
  </Dialog>
</template>
