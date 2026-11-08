<script setup lang="ts">
import { Check } from 'lucide-vue-next'

defineProps<{ version: string; steps: string[]; current: number }>()
</script>

<template>
  <aside
    class="drag relative flex w-[236px] shrink-0 flex-col justify-between overflow-hidden bg-surface-base px-7 pb-7 pt-8"
  >
    <div
      class="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/20 blur-3xl"
    />
    <div class="relative">
      <svg viewBox="0 0 256 256" class="h-16 w-16 drop-shadow-[0_8px_24px_rgba(83,252,24,0.35)]">
        <rect width="256" height="256" rx="58" fill="#53fc18" />
        <g fill="none" stroke="#0a0b0c" stroke-width="16" stroke-linecap="round">
          <path d="M92 90a54 54 0 0 0 0 76" />
          <path d="M164 90a54 54 0 0 1 0 76" />
          <path d="M66 62a90 90 0 0 0 0 132" />
          <path d="M190 62a90 90 0 0 1 0 132" />
        </g>
        <circle cx="128" cy="128" r="22" fill="#0a0b0c" />
      </svg>
      <div class="mt-4 text-xl font-bold tracking-tight">StreamStudio</div>
      <div class="text-2xs text-content-muted">Version {{ version }}</div>
    </div>
    <ol class="relative flex flex-col gap-3">
      <li v-for="(label, index) in steps" :key="label" class="flex items-center gap-3">
        <span
          class="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold transition-colors"
          :class="
            index < current
              ? 'bg-primary text-surface-window'
              : index === current
                ? 'bg-primary/20 text-primary ring-1 ring-primary'
                : 'bg-surface-field text-content-muted'
          "
        >
          <Check v-if="index < current" :size="12" :stroke-width="3" />
          <span v-else>{{ index + 1 }}</span>
        </span>
        <span
          :class="index === current ? 'font-semibold text-content-primary' : 'text-content-muted'"
        >
          {{ label }}
        </span>
      </li>
    </ol>
  </aside>
</template>
