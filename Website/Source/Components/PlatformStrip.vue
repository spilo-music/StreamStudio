<script setup lang="ts">
const platforms = ['Twitch', 'YouTube', 'Kick', 'Any RTMP server']
</script>

<template>
  <section class="mx-auto max-w-6xl px-5 py-16" aria-label="Supported platforms">
    <div v-reveal class="flex flex-col items-center gap-5 text-center">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-content-muted">Go live on</p>
      <ul class="flex flex-wrap items-center justify-center gap-3">
        <li
          v-for="platform in platforms"
          :key="platform"
          class="rounded-full border border-white/10 bg-white/5 px-5 py-2 text-sm font-medium text-content-secondary"
        >
          {{ platform }}
        </li>
      </ul>
    </div>
  </section>
</template>
