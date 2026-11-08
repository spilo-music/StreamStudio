<script setup lang="ts">
withDefaults(defineProps<{ label: string; hint?: string | undefined; tag?: 'label' | 'div' }>(), {
  hint: undefined,
  tag: 'label'
})
</script>

<template>
  <component :is="tag" class="grid grid-cols-[11rem_minmax(0,1fr)] items-center gap-4 py-1.5">
    <span class="flex flex-col">
      <span class="text-content-secondary">{{ label }}</span>
      <span v-if="hint" class="text-2xs text-content-muted">{{ hint }}</span>
    </span>
    <span class="flex min-w-0 items-center"><slot /></span>
  </component>
</template>
