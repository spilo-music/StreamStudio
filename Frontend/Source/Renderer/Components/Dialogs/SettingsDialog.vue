<script setup lang="ts">
import {
  Disc3,
  Gamepad2,
  Keyboard,
  Monitor,
  Radio,
  Settings2,
  Volume2,
  Wrench
} from 'lucide-vue-next'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { ref } from 'vue'
import type { Component } from 'vue'
import AdvancedPage from '@Renderer/Components/Settings/AdvancedPage.vue'
import AudioPage from '@Renderer/Components/Settings/AudioPage.vue'
import AutoSettingsDialog from '@Renderer/Components/Dialogs/AutoSettingsDialog.vue'
import GeneralPage from '@Renderer/Components/Settings/GeneralPage.vue'
import HotkeysPage from '@Renderer/Components/Settings/HotkeysPage.vue'
import OutputPage from '@Renderer/Components/Settings/OutputPage.vue'
import StreamPage from '@Renderer/Components/Settings/StreamPage.vue'
import XboxPage from '@Renderer/Components/Settings/XboxPage.vue'
import VideoPage from '@Renderer/Components/Settings/VideoPage.vue'
import { applyRecommendation } from '@Renderer/Services/AutoSettings'
import type { Recommendation } from '@Renderer/Services/AutoSettings'
import { validateUrl } from '@Renderer/Services/Destinations'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

type PageId = 'General' | 'Stream' | 'Xbox' | 'Output' | 'Audio' | 'Video' | 'Hotkeys' | 'Advanced'

const pages: { id: PageId; icon: Component }[] = [
  { id: 'General', icon: Settings2 },
  { id: 'Stream', icon: Radio },
  { id: 'Xbox', icon: Gamepad2 },
  { id: 'Output', icon: Disc3 },
  { id: 'Audio', icon: Volume2 },
  { id: 'Video', icon: Monitor },
  { id: 'Hotkeys', icon: Keyboard },
  { id: 'Advanced', icon: Wrench }
]

const settings = useSettingsStore()
const ui = useUiStore()
const motion = useMotion()
const draft = ref(settings.snapshot())
const page = ref<PageId>('Stream')
const autoOpen = ref(false)

function applyAuto(recommendation: Recommendation): void {
  applyRecommendation(draft.value, recommendation)
  autoOpen.value = false
  ui.notify('Automatic settings are filled in. Press OK to save them.', 'info')
}

function apply(): boolean {
  const broken = draft.value.stream.destinations.find(
    (destination) => destination.enabled && validateUrl(destination) !== null
  )
  if (broken !== undefined) {
    ui.notify(`${broken.name}: ${validateUrl(broken) ?? ''}`, 'error')
    page.value = 'Stream'
    return false
  }
  settings.replace(draft.value)
  return true
}

function accept(): void {
  if (apply()) {
    ui.closeDialog()
  }
}
</script>

<template>
  <Dialog
    visible
    modal
    header="Settings"
    :draggable="false"
    :style="{ width: '58rem' }"
    :pt="{ content: { class: '!p-0' } }"
    @update:visible="ui.closeDialog()"
  >
    <div class="flex h-[min(32rem,62vh)]">
      <nav class="flex w-48 shrink-0 flex-col gap-0.5 px-3 py-2">
        <button
          v-for="entry in pages"
          :key="entry.id"
          class="list-row"
          :class="page === entry.id ? 'list-row-active' : 'text-content-secondary'"
          @click="page = entry.id"
        >
          <component :is="entry.icon" :size="15" />
          {{ entry.id }}
        </button>
      </nav>
      <div class="min-w-0 flex-1 overflow-y-auto px-4 py-2">
        <Transition
          :css="false"
          mode="out-in"
          @enter="(el, done) => motion.enterPage(el as Element, done)"
          @leave="(el, done) => motion.leavePage(el as Element, done)"
        >
          <GeneralPage
            v-if="page === 'General'"
            v-model="draft.general"
            @auto-settings="autoOpen = true"
          />
          <StreamPage v-else-if="page === 'Stream'" v-model="draft.stream" />
          <XboxPage v-else-if="page === 'Xbox'" />
          <OutputPage v-else-if="page === 'Output'" v-model="draft.output" />
          <AudioPage v-else-if="page === 'Audio'" v-model="draft.audio" />
          <VideoPage v-else-if="page === 'Video'" v-model="draft.video" />
          <HotkeysPage v-else-if="page === 'Hotkeys'" v-model="draft.hotkeys" />
          <AdvancedPage v-else v-model="draft.advanced" />
        </Transition>
      </div>
    </div>
    <template #footer>
      <span class="mr-auto text-2xs text-content-muted"
        >Changes are applied when you press OK.</span
      >
      <Button text severity="secondary" label="Cancel" @click="ui.closeDialog()" />
      <Button label="OK" @click="accept" />
    </template>
  </Dialog>
  <AutoSettingsDialog
    v-if="autoOpen"
    :settings="draft"
    @apply="applyAuto"
    @close="autoOpen = false"
  />
</template>
