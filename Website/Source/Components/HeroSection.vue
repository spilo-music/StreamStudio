<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import { site } from '@Site/Config/SiteConfig'
import DownloadButton from './DownloadButton.vue'
import ScreenshotFrame from './ScreenshotFrame.vue'
</script>

<template>
  <section class="relative overflow-hidden pt-36">
    <div
      class="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_0%,rgba(83,252,24,0.2),transparent_70%)]"
      aria-hidden="true"
    />
    <div
      class="pointer-events-none absolute inset-0 bg-grid bg-[size:56px_56px] [mask-image:radial-gradient(70%_60%_at_50%_0%,black,transparent)]"
      aria-hidden="true"
    />
    <div class="relative mx-auto max-w-6xl px-5">
      <div class="mx-auto max-w-3xl text-center">
        <p
          v-reveal
          class="mx-auto inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-content-secondary"
        >
          <span class="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-brand" />
          Early access for Windows 10 and 11
        </p>
        <h1
          v-reveal="80"
          class="mt-6 text-balance text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl md:text-7xl"
        >
          Stream to Twitch and YouTube
          <span class="bg-gradient-to-r from-brand-light to-brand bg-clip-text text-transparent"
            >at once.</span
          >
        </h1>
        <p
          v-reveal="160"
          class="mx-auto mt-6 max-w-2xl text-pretty text-lg leading-relaxed text-content-secondary"
        >
          StreamStudio is a streaming app that is clean to use and sounds great: one-click voice
          filters, smooth scene transitions and your Xbox as a source, without a capture card.
        </p>
        <div
          v-reveal="240"
          class="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
        >
          <DownloadButton />
          <a
            href="#features"
            class="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-3.5 text-[15px] font-medium text-content-primary transition hover:bg-white/10"
          >
            See what is inside
            <ChevronDown :size="16" />
          </a>
        </div>
        <p v-reveal="300" class="mt-4 text-xs text-content-muted">
          Version {{ site.version }} · {{ site.sizeLabel }} · early build, not yet code signed
        </p>
      </div>

      <div v-reveal="360" class="relative mx-auto mt-16 max-w-5xl">
        <div
          class="pointer-events-none absolute -inset-x-10 -top-10 bottom-0 bg-[radial-gradient(50%_50%_at_50%_30%,rgba(83,252,24,0.22),transparent_70%)] blur-2xl"
          aria-hidden="true"
        />
        <ScreenshotFrame
          src="/screens/app-main.webp"
          alt="StreamStudio showing a gameplay scene with a webcam overlay, the scene list, sources and audio mixer"
          :width="3200"
          :height="2200"
          glow
          eager
          class="relative [mask-image:linear-gradient(to_bottom,black_78%,transparent)]"
        />
      </div>
    </div>
  </section>
</template>
