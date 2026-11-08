<script setup lang="ts">
import { Minus, X } from 'lucide-vue-next'

defineProps<{ canClose: boolean }>()

function minimize(): void {
  void window.installer.minimizeWindow()
}

function close(): void {
  void window.installer.closeWindow()
}
</script>

<template>
  <div class="no-drag absolute right-2 top-2 flex gap-1">
    <button
      class="flex h-7 w-7 items-center justify-center rounded text-content-muted hover:bg-surface-hover hover:text-content-primary"
      aria-label="Minimize"
      @click="minimize"
    >
      <Minus :size="15" />
    </button>
    <button
      class="flex h-7 w-7 items-center justify-center rounded text-content-muted hover:bg-status-danger hover:text-white disabled:opacity-30"
      aria-label="Close"
      :disabled="!canClose"
      @click="close"
    >
      <X :size="15" />
    </button>
  </div>
</template>
