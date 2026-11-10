<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import type { Component } from 'vue'

withDefaults(
  defineProps<{
    id?: string | undefined
    eyebrow: string
    icon: Component
    title: string
    text: string
    bullets: string[]
    note?: string | undefined
    reverse?: boolean
  }>(),
  { id: undefined, note: undefined, reverse: false }
)
</script>

<template>
  <section :id="id" class="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-28">
    <div class="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
      <div v-reveal :class="reverse ? 'lg:order-2' : ''">
        <p
          class="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand"
        >
          <component :is="icon" :size="16" />
          {{ eyebrow }}
        </p>
        <h2 class="mt-4 text-balance text-4xl font-bold leading-tight tracking-tight md:text-5xl">
          {{ title }}
        </h2>
        <p class="mt-5 text-pretty text-lg leading-relaxed text-content-secondary">{{ text }}</p>
        <ul class="mt-7 flex flex-col gap-3.5">
          <li v-for="bullet in bullets" :key="bullet" class="flex items-start gap-3">
            <span
              class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand"
            >
              <Check :size="13" :stroke-width="3" />
            </span>
            <span class="text-[15px] leading-relaxed text-content-secondary">{{ bullet }}</span>
          </li>
        </ul>
        <p
          v-if="note"
          class="mt-7 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-content-muted"
        >
          {{ note }}
        </p>
      </div>
      <div v-reveal="120" :class="reverse ? 'lg:order-1' : ''">
        <slot />
      </div>
    </div>
  </section>
</template>
