<script setup lang="ts">
import { SlidersHorizontal, WandSparkles } from 'lucide-vue-next'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import { computed, onMounted, ref } from 'vue'
import type { Component } from 'vue'
import AudioFiltersPanel from '@Renderer/Components/Mixer/AudioFiltersPanel.vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { useAudioStore } from '@Renderer/Stores/AudioStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

type PageId = 'General' | 'Voice filters'

const pages: { id: PageId; icon: Component }[] = [
  { id: 'General', icon: SlidersHorizontal },
  { id: 'Voice filters', icon: WandSparkles }
]

const audio = useAudioStore()
const ui = useUiStore()
const page = ref<PageId>('General')
const name = computed(() => ui.audioChannel ?? '')
const channel = computed(() => audio.channels.find((entry) => entry.name === name.value))
const devices = computed(() =>
  audio.devices.filter((device) => device.kind === channel.value?.kind)
)

onMounted(() => {
  void audio.loadDevices()
})

function changeDelay(value: number | null): void {
  void audio.setSyncOffset(name.value, Math.min(2000, Math.max(0, Math.round(value ?? 0))))
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="`Audio settings: ${name}`"
    :draggable="false"
    :style="{ width: '46rem', maxWidth: '96vw' }"
    :pt="{ content: { class: '!p-0' } }"
    @update:visible="ui.closeDialog()"
  >
    <div class="flex h-[min(30rem,62vh)]">
      <nav class="flex w-44 shrink-0 flex-col gap-0.5 px-3 py-2">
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
        <template v-if="page === 'General'">
          <SettingsSection title="Source">
            <SettingsRow
              v-if="channel !== undefined && channel.deviceId !== ''"
              label="Device"
              hint="The microphone or speakers this sound comes from"
            >
              <Select
                fluid
                option-label="name"
                option-value="id"
                :model-value="channel.deviceId"
                :options="devices"
                aria-label="Audio device"
                :overlay-style="{ maxWidth: '28rem' }"
                @update:model-value="(value: string) => void audio.setDevice(name, value)"
              />
            </SettingsRow>
            <p v-else class="text-2xs text-content-muted">
              This sound comes from a source in the scene. Its device is chosen in the source
              properties.
            </p>
          </SettingsSection>
          <SettingsSection title="Timing">
            <SettingsRow
              label="Delay"
              hint="Delays this sound so it lines up with the picture. Raise it if the voice comes before the video"
            >
              <InputNumber
                fluid
                suffix=" ms"
                :model-value="channel?.syncOffsetMs ?? 0"
                :min="0"
                :max="2000"
                :step="10"
                aria-label="Sync delay"
                @update:model-value="changeDelay"
              />
            </SettingsRow>
          </SettingsSection>
        </template>
        <AudioFiltersPanel v-else :channel="name" />
      </div>
    </div>
    <template #footer>
      <Button label="Done" @click="ui.closeDialog()" />
    </template>
  </Dialog>
</template>
