<script setup lang="ts">
import { EyeOff, KeyRound, PackageCheck } from 'lucide-vue-next'
import type { Component } from 'vue'

interface Point {
  icon: Component
  title: string
  text: string
}

const points: Point[] = [
  {
    icon: KeyRound,
    title: 'Your keys stay yours',
    text: 'Stream keys are kept in memory only. Sign-in tokens are stored encrypted on your own computer and never shown to the app window.'
  },
  {
    icon: PackageCheck,
    title: 'Updates you can verify',
    text: 'Every update is signed and checked before it installs. Only the parts that changed are downloaded, usually about 15 MB.'
  },
  {
    icon: EyeOff,
    title: 'No tracking',
    text: 'No analytics and no ads. The app talks to your streaming platforms, Microsoft for Xbox, and our update and sign-in server.'
  }
]
</script>

<template>
  <section id="security" class="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-28">
    <div v-reveal class="mx-auto max-w-2xl text-center">
      <h2 class="text-balance text-4xl font-bold tracking-tight md:text-5xl">
        Built to be trusted
      </h2>
      <p class="mt-5 text-lg text-content-secondary">
        A streaming app handles your accounts, so we treat that part with care.
      </p>
    </div>
    <ul class="mt-14 grid gap-4 md:grid-cols-3">
      <li
        v-for="(point, index) in points"
        :key="point.title"
        v-reveal="index * 90"
        class="rounded-2xl border border-white/10 bg-surface-base p-7 shadow-card"
      >
        <component :is="point.icon" :size="26" class="text-brand" />
        <h3 class="mt-5 text-lg font-semibold tracking-tight">{{ point.title }}</h3>
        <p class="mt-3 text-sm leading-relaxed text-content-muted">{{ point.text }}</p>
      </li>
    </ul>
    <p v-reveal class="mt-8 text-center text-sm text-content-muted">
      Read exactly what is stored and sent in the
      <a href="/privacy.html" class="text-brand underline-offset-4 hover:underline"
        >privacy policy</a
      >.
    </p>
  </section>
</template>
