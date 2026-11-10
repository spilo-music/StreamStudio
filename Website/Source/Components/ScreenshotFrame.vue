<script setup lang="ts">
withDefaults(
  defineProps<{
    src: string
    alt: string
    width: number
    height: number
    glow?: boolean
    eager?: boolean
  }>(),
  { glow: false, eager: false }
)
</script>

<template>
  <div
    class="overflow-hidden rounded-2xl border border-white/10 bg-surface-base"
    :class="glow ? 'shadow-glow' : 'shadow-card'"
  >
    <img
      :src="src"
      :alt="alt"
      :width="width"
      :height="height"
      :loading="eager ? 'eager' : 'lazy'"
      decoding="async"
      class="block h-auto w-full"
    />
  </div>
</template>
