<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, ref } from 'vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { GeneralSettings } from '@Renderer/Models/SettingsModel'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useUpdatesStore } from '@Renderer/Stores/UpdatesStore'

const model = defineModel<GeneralSettings>({ required: true })
const emit = defineEmits<{ autoSettings: [] }>()
const captureOptions = [
  { label: 'Automatic', value: 'Auto' },
  { label: 'Always', value: 'Always' },
  { label: 'Never', value: 'Never' }
]
const languages = ['English', 'Magyar', 'Deutsch', 'Español', 'Français']
const updates = useUpdatesStore()
const output = useOutputStore()
const confirmInstall = ref(false)

const updateText = computed(() => {
  const status = updates.status
  if (status === null) {
    return 'Loading...'
  }
  if (!status.supported) {
    return `Version ${status.currentVersion}. Updates work only in the installed app.`
  }
  switch (status.phase) {
    case 'checking':
      return `Version ${status.currentVersion}. Checking...`
    case 'downloading':
      return `Downloading version ${status.availableVersion}, ${String(Math.round(status.progress * 100))}%`
    case 'ready':
      return `Version ${status.availableVersion} is ready to install.`
    case 'reinstall':
      return `Version ${status.availableVersion} needs a fresh download of the installer.`
    case 'error':
      return status.error
    default:
      return `Version ${status.currentVersion}. You have the latest version.`
  }
})

function startInstall(): void {
  if (output.isStreaming) {
    confirmInstall.value = true
    return
  }
  void updates.apply()
}

function installNow(): void {
  confirmInstall.value = false
  void updates.apply()
}
</script>

<template>
  <SettingsSection title="General">
    <SettingsRow label="Language">
      <Select v-model="model.language" :options="languages" fluid />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Automatic settings">
    <SettingsRow
      label="Best settings for this computer"
      hint="Tests your internet and hardware, then picks bitrate, resolution, frame rate and encoder"
      tag="div"
    >
      <Button label="Run Auto Settings" size="small" @click="emit('autoSettings')" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Updates">
    <SettingsRow label="StreamStudio" :hint="updates.status?.notes ?? ''" tag="div">
      <div class="flex items-center gap-2">
        <span class="flex-1 text-content-secondary">{{ updateText }}</span>
        <Button
          v-if="updates.status?.phase === 'ready'"
          size="small"
          label="Restart and update"
          @click="startInstall"
        />
        <Button
          v-else-if="updates.status?.phase === 'reinstall' && updates.status.installerUrl !== ''"
          size="small"
          label="Open download page"
          as="a"
          :href="updates.status.installerUrl"
          target="_blank"
          rel="noopener noreferrer"
        />
        <Button
          v-else
          size="small"
          severity="secondary"
          label="Check now"
          :disabled="
            updates.status === null ||
            !updates.status.supported ||
            updates.status.phase === 'checking' ||
            updates.status.phase === 'downloading'
          "
          @click="updates.check()"
        />
      </div>
    </SettingsRow>
    <p v-if="updates.status?.lastResult" class="mt-2 text-2xs text-content-muted">
      {{ updates.status.lastResult }}
    </p>
  </SettingsSection>
  <SettingsSection title="Output">
    <SettingsRow label="Confirm stop streaming">
      <ToggleSwitch v-model="model.confirmStopStreaming" />
    </SettingsRow>
    <SettingsRow label="Confirm on exit">
      <ToggleSwitch v-model="model.confirmExit" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="Interface">
    <SettingsRow label="Animations" hint="Turn off on slower computers">
      <ToggleSwitch v-model="model.animations" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection title="System">
    <SettingsRow
      label="Hide from screen capture"
      hint="Automatic hides the window only while a Display Capture is visible. Screenshots of the window are blocked while hidden"
    >
      <Select
        v-model="model.captureProtection"
        :options="captureOptions"
        option-label="label"
        option-value="value"
        fluid
      />
    </SettingsRow>
    <SettingsRow
      label="Hotkeys in the background"
      hint="Lets the hotkeys work while a game or another program is in front. Another program that uses the same keys can block them"
    >
      <ToggleSwitch v-model="model.globalHotkeys" />
    </SettingsRow>
    <SettingsRow label="Show tray icon">
      <ToggleSwitch v-model="model.showTrayIcon" />
    </SettingsRow>
    <SettingsRow label="Check for updates automatically">
      <ToggleSwitch v-model="model.autoUpdates" />
    </SettingsRow>
  </SettingsSection>

  <Dialog
    :visible="confirmInstall"
    modal
    header="You are live"
    :draggable="false"
    :style="{ width: '26rem', maxWidth: '94vw' }"
    @update:visible="confirmInstall = false"
  >
    <p class="mb-5 text-content-secondary">
      Installing the update closes the app and stops your stream. Wait until the stream has ended if
      you can.
    </p>
    <div class="flex justify-end gap-2">
      <Button text severity="secondary" label="Not now" @click="confirmInstall = false" />
      <Button severity="danger" label="Stop and update" @click="installNow" />
    </div>
  </Dialog>
</template>
