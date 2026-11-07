<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <section class="mb-5 last:mb-0">
    <h3 class="mb-2 text-2xs font-semibold uppercase tracking-wider text-content-muted">
      {{ title }}
    </h3>
    <div class="rounded-md bg-surface-raised px-4 py-2"><slot /></div>
  </section>
</template>
