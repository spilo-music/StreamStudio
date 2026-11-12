<script setup lang="ts">
import { Monitor } from 'lucide-vue-next'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import PreviewCanvas from '@Renderer/Components/Layout/PreviewCanvas.vue'
import SessionInfoPanel from '@Renderer/Components/Panels/SessionInfoPanel.vue'
import { t } from '@Renderer/Services/I18n'
</script>

<template>
  <WidgetCard :title="t('Stream Preview')" :icon="Monitor">
    <PreviewCanvas />
    <template #footer>
      <SessionInfoPanel />
    </template>
  </WidgetCard>
</template>
