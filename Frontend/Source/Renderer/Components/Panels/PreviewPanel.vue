<script setup lang="ts">
import { Monitor } from 'lucide-vue-next'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import PreviewCanvas from '@Renderer/Views/CaptureView.vue'
import SessionInfoPanel from '@Renderer/Components/Panels/SessionInfoPanel.vue'
import { t } from '@Renderer/Services/I18n'
</script>

<template>
  <WidgetCard :title="t('Stream Preview')" :icon="Monitor">
    <template #actions
      ><div id="preview-tools" class="flex min-w-0 items-center gap-2 text-xs"
    /></template>
    <PreviewCanvas />
    <template #footer>
      <SessionInfoPanel />
    </template>
  </WidgetCard>
</template>
