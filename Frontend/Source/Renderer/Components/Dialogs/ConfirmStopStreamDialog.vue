<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const output = useOutputStore()
const ui = useUiStore()

async function confirmStop(): Promise<void> {
  ui.closeDialog()
  await output.stopStream()
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Stop streaming?')"
    :draggable="false"
    :style="{ width: '24rem' }"
    @update:visible="ui.closeDialog()"
  >
    <p class="mb-5 text-content-secondary">
      {{ t('Your stream will end and viewers will be disconnected.') }}
    </p>
    <div class="flex justify-end gap-2">
      <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
      <Button severity="danger" :label="t('Stop Streaming')" @click="confirmStop" />
    </div>
  </Dialog>
</template>
