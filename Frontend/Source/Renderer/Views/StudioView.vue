<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import AddSceneDialog from '@Renderer/Components/Dialogs/AddSceneDialog.vue'
import RenameSceneDialog from '@Renderer/Components/Dialogs/RenameSceneDialog.vue'
import RenameSourceDialog from '@Renderer/Components/Dialogs/RenameSourceDialog.vue'
import AudioChannelDialog from '@Renderer/Components/Dialogs/AudioChannelDialog.vue'
import WhatsNewDialog from '@Renderer/Components/Dialogs/WhatsNewDialog.vue'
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
import { useHotkeyActions } from '@Renderer/Services/UseHotkeyActions'
import type { HotkeyAction } from '@Renderer/Models/SettingsModel'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { shouldProtectWindow } from '@Renderer/Services/CaptureProtectionPolicy'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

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
const hotkeyActions = useHotkeyActions()
const lastGlobalPress = new Map<string, number>()
const GlobalDedupeMs = 300
let unsubscribeGlobal: (() => void) | null = null
const ui = useUiStore()

const { isOnline } = storeToRefs(connection)
const { activeSceneName } = storeToRefs(scenes)
const { dialog } = storeToRefs(ui)
const { selectedName } = storeToRefs(sources)

function handleKey(event: KeyboardEvent): void {
  const target = event.target as HTMLElement
  if (
    event.repeat ||
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  ) {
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
  if (combo === null) {
    return
  }
  const { hotkeys } = settings.current
  const action = (Object.keys(hotkeys) as HotkeyAction[]).find(
    (candidate) => hotkeys[candidate] !== '' && hotkeys[candidate] === combo
  )
  if (action === undefined) {
    return
  }
  if (Date.now() - (lastGlobalPress.get(action) ?? 0) < GlobalDedupeMs) {
    return
  }
  hotkeyActions.run(action)
}

function globalBindings(): { action: string; accelerator: string }[] {
  const { hotkeys } = settings.current
  return (Object.keys(hotkeys) as HotkeyAction[])
    .filter((action) => hotkeys[action] !== '')
    .map((action) => ({ action, accelerator: hotkeys[action] }))
}

watch(
  () => [settings.current.general.globalHotkeys, JSON.stringify(settings.current.hotkeys)],
  () => {
    const bindings = settings.current.general.globalHotkeys ? globalBindings() : []
    void settings.services.desktop
      .setGlobalHotkeys(bindings)
      .then((failed) => {
        if (failed.length > 0) {
          ui.notify(
            t(
              'Some hotkeys could not be reserved for use in the background. Another program may already use them.'
            ),
            'error'
          )
        }
      })
      .catch((error: unknown) => {
        ui.reportError(error)
      })
  },
  { immediate: true }
)

const protectWindow = computed(() =>
  shouldProtectWindow(settings.current.general.captureProtection, sources.entries)
)

watch(
  protectWindow,
  (hidden) => {
    void settings.services.desktop.setCaptureProtection(hidden).catch((e: unknown) => {
      ui.reportError(e)
    })
  },
  { immediate: true }
)

watch(
  () =>
    [
      settings.current.general.confirmExit,
      settings.current.general.showTrayIcon,
      settings.current.advanced.processPriority,
      settings.current.general.language
    ] as const,
  ([confirmExit, showTrayIcon, processPriority, language]) => {
    void settings.services.desktop
      .setAppPreferences({ confirmExit, showTrayIcon, processPriority, language })
      .catch((error: unknown) => {
        ui.reportError(error)
      })
  },
  { immediate: true }
)

watch(
  () => settings.current.general.autoUpdates,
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
  sources.select(null)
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
  void invoke<{ pending: number }>('recover_recordings', {
    folder: settings.current.output.recordingPath,
    inspectOnly: true
  })
    .then(({ pending }) => {
      if (pending > 0)
        ui.notify(
          'Interrupted recording found. Open Settings → Output → Recover recordings.',
          'info'
        )
    })
    .catch(() => {
      /* The Output page reports folder access errors on demand. */
    })
  window.addEventListener('keydown', handleKey)
  unsubscribeGlobal = settings.services.desktop.onGlobalHotkey((action) => {
    if (dialog.value !== null) return
    lastGlobalPress.set(action, Date.now())
    hotkeyActions.run(action as HotkeyAction)
  })
  scenes.initialize()
  audio.initialize()
  output.initialize()
  connection.initialize()
  void accounts.initialize()
  void xbox.initialize()
  void updates.initialize().then(() => updates.showWhatsNew())
  void nextTick(() => {
    motion.reveal('.widget-card')
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey)
  unsubscribeGlobal?.()
  scenes.dispose()
  audio.dispose()
  output.dispose()
  connection.dispose()
  accounts.dispose()
  xbox.dispose()
  updates.dispose()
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
    <RenameSceneDialog v-else-if="dialog === 'RenameScene'" />
    <RenameSourceDialog v-else-if="dialog === 'RenameSource'" />
    <AddSourceDialog v-else-if="dialog === 'AddSource'" />
    <SettingsDialog v-else-if="dialog === 'Settings'" />
    <ConfirmStopStreamDialog v-else-if="dialog === 'ConfirmStopStream'" />
    <StartStreamDialog v-else-if="dialog === 'StartStream'" />
    <SourcePropertiesDialog v-else-if="dialog === 'SourceProperties'" />
    <AudioChannelDialog v-else-if="dialog === 'AudioChannel'" />
    <WhatsNewDialog v-else-if="dialog === 'WhatsNew'" />
  </div>
</template>
