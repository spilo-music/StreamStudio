<script setup lang="ts">
import { ShieldAlert } from 'lucide-vue-next'
import { site } from '@Site/Config/SiteConfig'
import DownloadButton from './DownloadButton.vue'
</script>

<template>
  <section id="download" class="mx-auto max-w-6xl scroll-mt-24 px-5 pb-24 pt-10">
    <div
      v-reveal
      class="relative overflow-hidden rounded-3xl border border-brand/30 bg-gradient-to-b from-[#10200a] to-surface-window px-6 py-16 text-center shadow-glow md:px-16"
    >
      <div
        class="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgba(83,252,24,0.22),transparent_70%)]"
        aria-hidden="true"
      />
      <div class="relative">
        <img
          src="/favicon.svg"
          alt=""
          width="64"
          height="64"
          class="mx-auto rounded-2xl shadow-[0_10px_40px_-8px_rgba(83,252,24,0.6)]"
        />
        <h2 class="mt-6 text-balance text-4xl font-bold tracking-tight md:text-5xl">
          Ready to go live?
        </h2>
        <p class="mx-auto mt-4 max-w-xl text-lg text-content-secondary">
          Download StreamStudio {{ site.version }} for Windows and be streaming in a few minutes.
        </p>
        <div class="mt-8 flex justify-center">
          <DownloadButton />
        </div>
        <p class="mt-4 text-xs text-content-muted">
          {{ site.sizeLabel }} · Windows 10 and 11, 64-bit · updates itself
        </p>
        <div
          class="mx-auto mt-10 max-w-2xl rounded-2xl border border-white/10 bg-surface-window/70 p-5 text-left"
        >
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-content-muted">
            SHA-256 checksum
          </p>
          <p class="mt-2 break-all font-mono text-[13px] leading-relaxed text-content-secondary">
            {{ site.sha256 }}
          </p>
          <p class="mt-4 flex items-start gap-2.5 text-sm leading-relaxed text-content-muted">
            <ShieldAlert :size="18" class="mt-0.5 shrink-0 text-status-warning" />
            Windows may warn about an unknown publisher because this early build is not code signed
            yet. Choose More information, then Run anyway.
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
