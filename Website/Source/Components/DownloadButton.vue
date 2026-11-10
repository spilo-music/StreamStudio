<script setup lang="ts">
import { Download } from 'lucide-vue-next'
import { site } from '@Site/Config/SiteConfig'

withDefaults(defineProps<{ label?: string }>(), { label: 'Download for Windows' })
</script>

<template>
  <a
    :href="site.downloadUrl"
    class="group inline-flex items-center justify-center gap-2.5 rounded-xl bg-brand px-6 py-3.5 text-[15px] font-semibold text-surface-window shadow-[0_10px_40px_-10px_rgba(83,252,24,0.6)] transition duration-200 hover:bg-brand-light hover:shadow-[0_14px_50px_-8px_rgba(83,252,24,0.75)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
  >
    <Download :size="18" class="transition-transform duration-200 group-hover:translate-y-0.5" />
    {{ label }}
  </a>
</template>
