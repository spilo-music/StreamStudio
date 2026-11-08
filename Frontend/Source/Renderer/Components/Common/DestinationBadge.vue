<script setup lang="ts">
import { computed } from 'vue'
import type { DestinationKind } from '@Renderer/Models/SettingsModel'

const props = defineProps<{ kind: DestinationKind }>()

const style = computed(() => {
  switch (props.kind) {
    case 'twitch':
      return { letter: 'T', background: '#9146ff', color: '#ffffff' }
    case 'youtube':
      return { letter: 'Y', background: '#ff0033', color: '#ffffff' }
    case 'kick':
      return { letter: 'K', background: '#53fc18', color: '#0a0b0c' }
    default:
      return { letter: 'R', background: '#2b2e32', color: '#c4c7cc' }
  }
})
</script>

<template>
  <span
    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold"
    :style="{ background: style.background, color: style.color }"
    >{{ style.letter }}</span
  >
</template>
