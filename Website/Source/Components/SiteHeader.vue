<script setup lang="ts">
const links = [
  { label: 'Features', href: '/#features' },
  { label: 'Voice', href: '/#voice' },
  { label: 'Xbox', href: '/#xbox' },
  { label: 'Security', href: '/#security' },
  { label: 'FAQ', href: '/#faq' }
]
</script>

<template>
  <header
    class="fixed inset-x-0 top-0 z-50 border-b border-white/5 bg-surface-window/70 backdrop-blur-xl"
  >
    <div class="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
      <a href="/" class="flex items-center gap-2.5" aria-label="StreamStudio home">
        <img src="/favicon.svg" alt="" width="30" height="30" class="rounded-lg" />
        <span class="text-[15px] font-semibold tracking-tight">StreamStudio</span>
      </a>
      <nav class="hidden items-center gap-1 md:flex" aria-label="Main">
        <a
          v-for="link in links"
          :key="link.label"
          :href="link.href"
          class="rounded-lg px-3.5 py-2 text-sm text-content-secondary transition hover:bg-white/5 hover:text-content-primary"
          >{{ link.label }}</a
        >
      </nav>
      <a
        href="/#download"
        class="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-surface-window transition hover:bg-brand-light"
        >Download</a
      >
    </div>
  </header>
</template>
