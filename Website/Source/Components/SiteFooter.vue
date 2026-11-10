<script setup lang="ts">
import { site } from '@Site/Config/SiteConfig'
</script>

<template>
  <footer class="border-t border-white/5">
    <div class="mx-auto max-w-6xl px-5 py-12">
      <div class="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <div class="max-w-sm">
          <a href="/" class="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" width="28" height="28" class="rounded-lg" />
            <span class="text-[15px] font-semibold tracking-tight">StreamStudio</span>
          </a>
          <p class="mt-4 text-sm leading-relaxed text-content-muted">
            A streaming app for Windows with studio-grade voice filters.
          </p>
        </div>
        <nav
          class="flex flex-wrap gap-x-8 gap-y-3 text-sm text-content-secondary"
          aria-label="Footer"
        >
          <a href="/#features" class="transition hover:text-content-primary">Features</a>
          <a href="/#security" class="transition hover:text-content-primary">Security</a>
          <a href="/#faq" class="transition hover:text-content-primary">FAQ</a>
          <a href="/privacy.html" class="transition hover:text-content-primary">Privacy policy</a>
          <a
            v-if="site.contactEmail !== ''"
            :href="`mailto:${site.contactEmail}`"
            class="transition hover:text-content-primary"
            >Contact</a
          >
        </nav>
      </div>
      <p class="mt-10 max-w-3xl text-xs leading-relaxed text-content-muted">
        StreamStudio is an independent project. It is not affiliated with or endorsed by Twitch,
        YouTube, Google, Kick, Microsoft, Xbox or the OBS Project. All product names and logos are
        trademarks of their owners. StreamStudio is built on libobs from OBS Studio, licensed under
        the GNU General Public License.
      </p>
      <p class="mt-4 text-xs text-content-muted">© {{ new Date().getFullYear() }} StreamStudio</p>
    </div>
  </footer>
</template>
