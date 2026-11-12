<script setup lang="ts">
import { computed } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { useUpdatesStore } from '@Renderer/Stores/UpdatesStore'
import { t } from '@Renderer/Services/I18n'

const updates = useUpdatesStore()

const items = computed(() =>
  (updates.whatsNew?.notes ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((line) => line !== '')
)

function close(): void {
  void updates.dismissWhatsNew()
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('What\'s new in {version}', { version: updates.whatsNew?.version ?? '' })"
    :draggable="false"
    :style="{ width: '30rem', maxWidth: '94vw' }"
    @update:visible="close"
  >
    <p class="mb-3 text-content-secondary">
      {{ t('StreamStudio has been updated. Here is what changed:') }}
    </p>
    <ul v-if="items.length > 0" class="mb-5 flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-1">
      <li v-for="item in items" :key="item" class="flex gap-2.5">
        <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-status-success" />
        <span>{{ item }}</span>
      </li>
    </ul>
    <p v-else class="mb-5 text-content-muted">
      {{ t('This update contains improvements and fixes.') }}
    </p>
    <div class="flex justify-end">
      <Button :label="t('Got it')" @click="close" />
    </div>
  </Dialog>
</template>
