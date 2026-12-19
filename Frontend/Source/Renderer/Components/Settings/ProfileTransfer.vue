<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import SettingsSection from './SettingsSection.vue'
import { useSettingsStore } from '../../Stores/SettingsStore'
import { useUiStore } from '../../Stores/UiStore'
import { capture, collection, filters } from '../../Services/NativeStudio'
import { exportStudio, parseStudio, installStudio } from '../../Services/StudioProfile'

const settings = useSettingsStore()
const ui = useUiStore()
const pending = shallowRef<ReturnType<typeof parseStudio> | null>(null)
const busy = ref(false)
const blocked = computed(
  () => busy.value || capture.active.value || capture.busy.value || capture.encoding.value
)

async function transfer(save: boolean) {
  if (blocked.value) return
  busy.value = true
  try {
    if (save) {
      const data = exportStudio(settings.snapshot(), collection, filters)
      if (await invoke<boolean>('export_profile', { data })) ui.notify('Profile exported.', 'info')
    } else {
      const data = await invoke<string | null>('import_profile')
      if (data !== null) pending.value = parseStudio(data)
    }
  } catch (error) {
    ui.reportError(error)
  } finally {
    busy.value = false
  }
}
function apply() {
  if (!pending.value || blocked.value) return
  try {
    installStudio(localStorage, pending.value)
    window.location.reload()
  } catch (error) {
    pending.value = null
    ui.reportError(error)
  }
}
</script>
<template>
  <SettingsSection title="Studio profile">
    <p class="text-2xs text-content-secondary">
      Export saved settings, scenes, transitions and voice filters. Includes local media paths and
      embedded images. Stream keys and custom server addresses are excluded.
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
    :style="{ width: '27rem' }"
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
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="pending = null" />
      <Button label="Import and reload" :disabled="blocked" @click="apply" />
    </template>
  </Dialog>
</template>
