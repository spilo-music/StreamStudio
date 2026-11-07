<script setup lang="ts">
import { Monitor } from 'lucide-vue-next'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import PreviewCanvas from '@Renderer/Components/Layout/PreviewCanvas.vue'
</script>

<template>
  <WidgetCard title="Stream Preview" :icon="Monitor">
    <PreviewCanvas class="mb-3" />
  </WidgetCard>
</template>
