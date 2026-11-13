<script setup lang="ts">
import { FaqEntries } from '@Site/Content/FaqEntries'
</script>

<template>
  <section id="faq" class="section" aria-labelledby="faq-h">
    <div class="wrap">
      <div class="section-head">
        <h2 id="faq-h">Questions before you download.</h2>
      </div>
      <div class="faq">
        <div v-for="entry in FaqEntries" :key="entry.question" class="faq__item">
          <h3>{{ entry.question }}</h3>
          <p>{{ entry.answer }}</p>
        </div>
      </div>
    </div>
  </section>
</template>
