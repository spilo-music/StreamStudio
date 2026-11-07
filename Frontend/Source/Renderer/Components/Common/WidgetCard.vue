<script setup lang="ts">
import type { Component } from 'vue'

defineProps<{ title: string; icon?: Component }>()
</script>

<template>
  <section
    class="widget-card flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md bg-surface-base"
  >
    <header class="flex h-11 shrink-0 items-center gap-2.5 px-4">
      <component :is="icon" v-if="icon" :size="15" class="text-content-secondary" />
      <h2 class="flex-1 truncate text-[13px] font-semibold">{{ title }}</h2>
      <slot name="actions" />
    </header>
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto"><slot /></div>
    <footer v-if="$slots.footer" class="flex h-10 shrink-0 items-center gap-0.5 px-2">
      <slot name="footer" />
    </footer>
  </section>
</template>
