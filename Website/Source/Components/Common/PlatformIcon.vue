<script setup lang="ts">
import { computed } from 'vue'
import { PlatformMarks } from '@Site/Content/Platforms'
import type { PlatformKind } from '@Site/Types/Content'

const props = defineProps<{ kind: PlatformKind }>()

const mark = computed(() => PlatformMarks[props.kind])
</script>

<template>
  <svg class="platform-icon" viewBox="0 0 24 24" role="img" :aria-label="mark.label">
    <path :d="mark.path" :fill="mark.color" />
  </svg>
</template>
