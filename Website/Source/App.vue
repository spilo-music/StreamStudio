<script setup lang="ts">
import SiteFooter from '@Site/Components/Layout/SiteFooter.vue'
import { Brand } from '@Site/Content/Brand'
import SiteHeader from '@Site/Components/Layout/SiteHeader.vue'
import AccountsSection from '@Site/Components/Sections/AccountsSection.vue'
import FaqSection from '@Site/Components/Sections/FaqSection.vue'
import HeroSection from '@Site/Components/Sections/HeroSection.vue'
import IncludedSection from '@Site/Components/Sections/IncludedSection.vue'
import MultistreamSection from '@Site/Components/Sections/MultistreamSection.vue'
import StudioSection from '@Site/Components/Sections/StudioSection.vue'
</script>

<template>
  <SiteHeader />
  <main id="top">
    <HeroSection />
    <MultistreamSection />
    <StudioSection />
    <AccountsSection />
    <IncludedSection />
    <FaqSection />
  </main>
  <SiteFooter />
  <nav class="actionbar" aria-label="Quick actions">
    <a class="btn btn--primary" :href="Brand.downloadTarget">{{ Brand.mainAction }}</a>
  </nav>
</template>
