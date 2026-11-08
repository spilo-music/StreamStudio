<script setup lang="ts">
import { Radio } from 'lucide-vue-next'
import { computed } from 'vue'
import type { DestinationKind } from '@Renderer/Models/SettingsModel'
import { PlatformIcons } from '@Renderer/Services/PlatformIcons'

const props = withDefaults(defineProps<{ kind: DestinationKind; size?: number }>(), { size: 24 })

const icon = computed(() => PlatformIcons[props.kind] ?? null)
const box = computed(() => ({
  width: `${String(props.size)}px`,
  height: `${String(props.size)}px`
}))
</script>

<template>
  <span
    class="flex shrink-0 items-center justify-center rounded-md bg-[#17191c] ring-1 ring-white/10"
    :style="box"
    aria-hidden="true"
  >
    <svg
      v-if="icon !== null"
      viewBox="0 0 24 24"
      :width="Math.round(size * 0.7)"
      :height="Math.round(size * 0.7)"
      :fill="icon.color"
    >
      <path :d="icon.path" fill-rule="evenodd" />
    </svg>
    <Radio v-else :size="Math.round(size * 0.6)" class="text-content-muted" />
  </span>
</template>
