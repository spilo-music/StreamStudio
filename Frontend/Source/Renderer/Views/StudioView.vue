<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import AddSceneDialog from '@Renderer/Components/Dialogs/AddSceneDialog.vue'
import AudioFiltersDialog from '@Renderer/Components/Dialogs/AudioFiltersDialog.vue'
import StartStreamDialog from '@Renderer/Components/Dialogs/StartStreamDialog.vue'
import ConfirmStopStreamDialog from '@Renderer/Components/Dialogs/ConfirmStopStreamDialog.vue'
import AddSourceDialog from '@Renderer/Components/Dialogs/AddSourceDialog.vue'
import SettingsDialog from '@Renderer/Components/Dialogs/SettingsDialog.vue'
import SourcePropertiesDialog from '@Renderer/Components/Dialogs/SourcePropertiesDialog.vue'
import ToastHost from '@Renderer/Components/Layout/ToastHost.vue'
import TopBar from '@Renderer/Components/Layout/TopBar.vue'
import AudioMixerPanel from '@Renderer/Components/Panels/AudioMixerPanel.vue'
import PreviewPanel from '@Renderer/Components/Panels/PreviewPanel.vue'
import ScenesPanel from '@Renderer/Components/Panels/ScenesPanel.vue'
import SourcesPanel from '@Renderer/Components/Panels/SourcesPanel.vue'
import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { useAccountsStore } from '@Renderer/Stores/AccountsStore'
import { useUpdatesStore } from '@Renderer/Stores/UpdatesStore'
import { useXboxStore } from '@Renderer/Stores/XboxStore'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useMotion } from '@Renderer/Services/UseMotion'
import { formatHotkey } from '@Renderer/Services/HotkeyFormatter'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { shouldProtectWindow } from '@Renderer/Services/CaptureProtectionPolicy'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

const connection = useConnectionStore()
const accounts = useAccountsStore()
const xbox = useXboxStore()
const updates = useUpdatesStore()
const scenes = useSceneStore()
const audio = useAudioStore()
const output = useOutputStore()
const sources = useSourceStore()
const settings = useSettingsStore()
const motion = useMotion()
const ui = useUiStore()

const { isOnline } = storeToRefs(connection)
const { activeSceneName } = storeToRefs(scenes)
const { dialog } = storeToRefs(ui)
const { selectedName } = storeToRefs(sources)

function handleKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement
  if (target.tagName === 'INPUT' || target.tagName === 'SELECT') {
    return
  }
  if (dialog.value !== null) {
    return
  }
  if (event.key === 'Delete' && selectedName.value !== null) {
    void sources.removeSelected()
    return
  }
  if (event.ctrlKey && event.key === ',') {
    ui.openDialog('Settings')
    return
  }
  const combo = formatHotkey(event)
  const { hotkeys } = settings.current
  if (combo === null) {
    return
  }
  if (combo === hotkeys.StartStreaming) {
    void output.startStream()
  } else if (combo === hotkeys.StopStreaming) {
    void output.stopStream()
  } else if (combo === hotkeys.StartRecording) {
    void output.startRecording()
  } else if (combo === hotkeys.StopRecording) {
    void output.stopRecording()
  }
}

const protectWindow = computed(() =>
  shouldProtectWindow(settings.current.general.captureProtection, sources.entries)
)

watch(
  protectWindow,
  (hidden) => {
    void window.desktop.setCaptureProtection(hidden)
  },
  { immediate: true }
)

watch(
  () => settings.current.general.checkForUpdates,
  (enabled) => {
    void updates.setAutomatic(enabled)
  },
  { immediate: true }
)

watch(
  () => settings.current.general.animations,
  () => {
    motion.apply()
  },
  { immediate: true }
)

watch(activeSceneName, () => {
  void sources.refresh()
  void audio.refreshChannels()
})

watch(
  () => scenes.scenes.map((scene) => scene.name).join('\n'),
  () => {
    void sources.refresh()
  }
)

let settingsTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () =>
    JSON.stringify([
      settings.current.video,
      settings.current.output,
      settings.current.stream.bitrateKbps
    ]),
  () => {
    if (!isOnline.value) {
      return
    }
    if (settingsTimer !== null) {
      clearTimeout(settingsTimer)
    }
    settingsTimer = setTimeout(() => {
      settingsTimer = null
      void output.applySettings()
    }, 400)
  }
)

watch(isOnline, (online) => {
  if (online) {
    output.resetApplied()
    void output.applySettings()
    void scenes.refresh().then(() => sources.refresh())
    void audio.refresh()
  } else {
    audio.clearLevels()
  }
})

onMounted(() => {
  window.addEventListener('keydown', handleKey)
  scenes.initialize()
  audio.initialize()
  output.initialize()
  void connection.initialize()
  void accounts.initialize()
  void xbox.initialize()
  void updates.initialize()
  void nextTick(() => {
    motion.reveal('.widget-card')
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey)
  scenes.dispose()
  audio.dispose()
  output.dispose()
  connection.dispose()
})
</script>

<template>
  <div class="flex h-full flex-col">
    <TopBar />
    <main class="studio-grid min-h-0 flex-1 px-1.5 pb-1.5">
      <PreviewPanel class="studio-preview" />
      <ScenesPanel class="studio-scenes" />
      <SourcesPanel class="studio-sources" />
      <AudioMixerPanel class="studio-mixer" />
    </main>
    <ToastHost />
    <AddSceneDialog v-if="dialog === 'AddScene'" />
    <AddSourceDialog v-else-if="dialog === 'AddSource'" />
    <SettingsDialog v-else-if="dialog === 'Settings'" />
    <ConfirmStopStreamDialog v-else-if="dialog === 'ConfirmStopStream'" />
    <StartStreamDialog v-else-if="dialog === 'StartStream'" />
    <SourcePropertiesDialog v-else-if="dialog === 'SourceProperties'" />
    <AudioFiltersDialog v-else-if="dialog === 'AudioFilters'" />
  </div>
</template>
