<script setup lang="ts">
import ProfileTransfer from './ProfileTransfer.vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, ref } from 'vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { Languages } from '@Common/I18n'
import type { GeneralSettings } from '@Renderer/Models/SettingsModel'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useUpdatesStore } from '@Renderer/Stores/UpdatesStore'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<GeneralSettings>({ required: true })
const emit = defineEmits<{ autoSettings: [] }>()
const captureOptions = [
  { label: t('Automatic'), value: 'Auto' },
  { label: t('Always'), value: 'Always' },
  { label: t('Never'), value: 'Never' }
]
const updates = useUpdatesStore()
const output = useOutputStore()
const confirmInstall = ref(false)

const updateText = computed(() => {
  const status = updates.status
  if (status === null) {
    return t('Loading...')
  }
  if (!status.supported) {
    return t('Version {version}. Updates work only in the installed app.', {
      version: status.currentVersion
    })
  }
  switch (status.phase) {
    case 'checking':
      return t('Version {version}. Checking...', { version: status.currentVersion })
    case 'downloading':
      return t('Downloading version {version}, {percent}%', {
        version: status.availableVersion,
        percent: Math.round(status.progress * 100)
      })
    case 'ready':
      return t('Version {version} is ready to install.', { version: status.availableVersion })
    case 'reinstall':
      return t('Version {version} needs a fresh download of the installer.', {
        version: status.availableVersion
      })
    case 'error':
      return status.error
    default:
      return t('Version {version}. You have the latest version.', {
        version: status.currentVersion
      })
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
  <SettingsSection :title="t('Language')">
    <SettingsRow :label="t('Language')" :hint="t('Applies as soon as you press OK')">
      <Select
        v-model="model.language"
        :options="[...Languages]"
        option-label="label"
        option-value="code"
        fluid
      />
    </SettingsRow>
  </SettingsSection>
  <ProfileTransfer />
  <SettingsSection :title="t('Automatic settings')">
    <SettingsRow
      :label="t('Best settings for this computer')"
      :hint="
        t(
          'Tests your internet and hardware, then picks bitrate, resolution, frame rate and encoder'
        )
      "
      tag="div"
    >
      <Button :label="t('Run Auto Settings')" size="small" @click="emit('autoSettings')" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Updates')">
    <SettingsRow :label="t('StreamStudio')" :hint="updates.status?.notes ?? ''" tag="div">
      <div class="flex items-center gap-2">
        <span class="flex-1 text-content-secondary">{{ updateText }}</span>
        <Button
          v-if="updates.status?.phase === 'ready'"
          size="small"
          :label="t('Restart and update')"
          @click="startInstall"
        />
        <Button
          v-else-if="updates.status?.phase === 'reinstall' && updates.status.installerUrl !== ''"
          size="small"
          :label="t('Open download page')"
          as="a"
          :href="updates.status.installerUrl"
          target="_blank"
          rel="noopener noreferrer"
        />
        <Button
          v-else
          size="small"
          severity="secondary"
          :label="t('Check now')"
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
  <SettingsSection :title="t('Output')">
    <SettingsRow :label="t('Confirm stop streaming')">
      <ToggleSwitch v-model="model.confirmStopStreaming" />
    </SettingsRow>
    <SettingsRow :label="t('Confirm on exit')">
      <ToggleSwitch v-model="model.confirmExit" :aria-label="t('Confirm on exit')" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('Interface')">
    <SettingsRow :label="t('Animations')" :hint="t('Turn off on slower computers')">
      <ToggleSwitch v-model="model.animations" :aria-label="t('Animations')" />
    </SettingsRow>
  </SettingsSection>
  <SettingsSection :title="t('System')">
    <SettingsRow
      :label="t('Hide from screen capture')"
      :hint="
        t(
          'Automatic hides the window only while a Display Capture is visible. Screenshots of the window are blocked while hidden'
        )
      "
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
      :label="t('Hotkeys in the background')"
      :hint="
        t(
          'Lets the hotkeys work while a game or another program is in front. Another program that uses the same keys can block them'
        )
      "
    >
      <ToggleSwitch v-model="model.globalHotkeys" :aria-label="t('Hotkeys in the background')" />
    </SettingsRow>
    <SettingsRow :label="t('Show tray icon')">
      <ToggleSwitch v-model="model.showTrayIcon" :aria-label="t('Show tray icon')" />
    </SettingsRow>
    <SettingsRow :label="t('Check for updates automatically')">
      <ToggleSwitch v-model="model.autoUpdates" :disabled="!updates.status?.supported" />
    </SettingsRow>
  </SettingsSection>

  <Dialog
    :visible="confirmInstall"
    modal
    :header="t('You are live')"
    :draggable="false"
    :style="{ width: '26rem', maxWidth: '94vw' }"
    @update:visible="confirmInstall = false"
  >
    <p class="mb-5 text-content-secondary">
      {{
        t(
          'Installing the update closes the app and stops your stream. Wait until the stream has ended if you can.'
        )
      }}
    </p>
    <div class="flex justify-end gap-2">
      <Button text severity="secondary" :label="t('Not now')" @click="confirmInstall = false" />
      <Button severity="danger" :label="t('Stop and update')" @click="installNow" />
    </div>
  </Dialog>
</template>
