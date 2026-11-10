<script setup lang="ts">
interface Level {
  label: string
  tone: string
  tip: string
  line: string
}

const levels: Level[] = [
  {
    label: 'Excellent',
    tone: 'bg-brand',
    tip: 'Everything is smooth. Nothing to do.',
    line: '0,12 12,11 24,12 36,10 48,12 60,11 72,12'
  },
  {
    label: 'Unstable',
    tone: 'bg-status-warning',
    tip: 'The connection is struggling. Lower the bitrate or use a cable instead of Wi-Fi.',
    line: '0,10 12,4 24,12 36,2 48,13 60,5 72,11'
  },
  {
    label: 'Bad',
    tone: 'bg-status-danger',
    tip: 'The computer cannot keep up. Lower the resolution or frame rate, or pick a hardware encoder.',
    line: '0,3 12,13 24,2 36,14 48,1 60,15 72,3'
  }
]
</script>

<template>
  <section class="mx-auto max-w-6xl px-5 py-10 md:py-16">
    <div
      v-reveal
      class="overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-surface-base to-surface-window p-8 shadow-card md:p-14"
    >
      <div class="mx-auto max-w-2xl text-center">
        <h2 class="text-balance text-3xl font-bold tracking-tight md:text-4xl">
          Know before your viewers do
        </h2>
        <p class="mt-4 text-lg text-content-secondary">
          While you are live, StreamStudio rates the stream every second and tells you what to
          change in plain words.
        </p>
      </div>
      <ul class="mt-10 grid gap-4 md:grid-cols-3">
        <li
          v-for="level in levels"
          :key="level.label"
          class="rounded-2xl border border-white/10 bg-surface-raised p-5"
        >
          <div class="flex items-center gap-3">
            <span class="h-2.5 w-2.5 rounded-full" :class="level.tone" />
            <span class="text-[15px] font-semibold">{{ level.label }}</span>
            <svg
              width="72"
              height="16"
              viewBox="0 0 72 16"
              class="ml-auto text-content-muted"
              aria-hidden="true"
            >
              <polyline :points="level.line" fill="none" stroke="currentColor" stroke-width="1.4" />
            </svg>
          </div>
          <p class="mt-3 text-sm leading-relaxed text-content-muted">{{ level.tip }}</p>
        </li>
      </ul>
      <p class="mt-6 text-center text-xs text-content-muted">Illustration of the live indicator.</p>
    </div>
  </section>
</template>
