<script setup lang="ts">
import {
  Activity,
  Clapperboard,
  Keyboard,
  Layers,
  MoveHorizontal,
  ShieldCheck,
  Timer,
  Wand2
} from 'lucide-vue-next'
import type { Component } from 'vue'

interface Feature {
  icon: Component
  title: string
  text: string
}

const features: Feature[] = [
  {
    icon: Clapperboard,
    title: 'Smooth transitions',
    text: 'Cut, fade, slide or swipe between scenes, with a transition length you choose.'
  },
  {
    icon: Layers,
    title: 'Scenes inside scenes',
    text: 'Add a whole scene as a source of another one, like a ready-made lower third or intro.'
  },
  {
    icon: Activity,
    title: 'Stream health',
    text: 'A live rating while you stream. It tells you whether the connection or your computer is struggling.'
  },
  {
    icon: Wand2,
    title: 'Automatic settings',
    text: 'Tests your internet and computer, then picks bitrate, resolution, frame rate and encoder for you.'
  },
  {
    icon: MoveHorizontal,
    title: 'Snap guides',
    text: 'Centre and edge guides appear as you move and resize sources, so layouts line up first time.'
  },
  {
    icon: Keyboard,
    title: 'Hotkeys that reach your game',
    text: 'Mute the microphone or switch scenes with a key press, and switch on background hotkeys to use them while a game is in front.'
  },
  {
    icon: Timer,
    title: 'Lip-sync delay',
    text: 'Delay any audio channel by a few milliseconds until voice and picture match perfectly.'
  },
  {
    icon: ShieldCheck,
    title: 'Safe updates',
    text: 'Signed updates download only what changed, then install when you say so.'
  }
]
</script>

<template>
  <section id="features" class="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-28">
    <div v-reveal class="mx-auto max-w-2xl text-center">
      <h2 class="text-balance text-4xl font-bold tracking-tight md:text-5xl">
        Everything you need to go live
      </h2>
      <p class="mt-5 text-lg text-content-secondary">
        The details streamers ask for, built in and ready from the first launch.
      </p>
    </div>
    <ul class="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <li
        v-for="(feature, index) in features"
        :key="feature.title"
        v-reveal="(index % 4) * 70"
        class="group rounded-2xl border border-white/10 bg-surface-base p-6 shadow-card transition duration-300 hover:-translate-y-1 hover:border-brand/40"
      >
        <span
          class="flex h-11 w-11 items-center justify-center rounded-xl bg-brand/10 text-brand transition group-hover:bg-brand group-hover:text-surface-window"
        >
          <component :is="feature.icon" :size="21" />
        </span>
        <h3 class="mt-5 text-[17px] font-semibold tracking-tight">{{ feature.title }}</h3>
        <p class="mt-2 text-sm leading-relaxed text-content-muted">{{ feature.text }}</p>
      </li>
    </ul>
  </section>
</template>
