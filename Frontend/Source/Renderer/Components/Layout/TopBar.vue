<script setup lang="ts">
import { Circle, Radio, Settings, Square } from 'lucide-vue-next'
import Button from 'primevue/button'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const output = useOutputStore()
const ui = useUiStore()
const { connection, isOnline } = storeToRefs(useConnectionStore())
const { isStreaming, isRecording, streamBusy, recordingBusy } = storeToRefs(output)

const tone = computed(() => {
  if (connection.value === 'Connected') {
    return 'bg-status-success'
  }
  return connection.value === 'Connecting' ? 'bg-status-warning' : 'bg-status-danger'
})
</script>

<template>
  <header class="app-drag flex h-14 shrink-0 items-center justify-between px-5">
    <span class="flex items-center gap-2 text-2xs text-content-muted">
      <span class="h-2 w-2 rounded-full" :class="tone" />
      {{ t(connection) }}
    </span>
    <div class="app-no-drag flex items-center gap-2">
      <Button
        text
        severity="secondary"
        :aria-label="t('Settings')"
        @click="ui.openDialog('Settings')"
      >
        <Settings :size="16" />
      </Button>
      <Button
        size="small"
        severity="secondary"
        :disabled="!isOnline || recordingBusy || isStreaming"
        @click="output.toggleRecording()"
      >
        <Square v-if="isRecording" :size="13" class="text-status-live" />
        <Circle v-else :size="13" class="text-status-live" />
        {{ isRecording ? t('Stop Recording') : t('Record') }}
      </Button>
      <Button
        size="small"
        :severity="isStreaming ? 'danger' : undefined"
        :disabled="!isOnline || streamBusy || (isRecording && !isStreaming)"
        @click="output.toggleStream()"
      >
        <Radio :size="14" />
        {{ isStreaming ? t('Stop Streaming') : t('Go Live') }}
      </Button>
    </div>
  </header>
</template>
