<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useUiStore } from '@Renderer/Stores/UiStore'

const { notice } = storeToRefs(useUiStore())
const motion = useMotion()
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex justify-center">
    <Transition
      :css="false"
      @enter="(el, done) => motion.enterToast(el as Element, done)"
      @leave="(el, done) => motion.leaveToast(el as Element, done)"
    >
      <div
        v-if="notice"
        role="status"
        class="rounded-md bg-surface-hover px-4 py-2.5 shadow-xl"
        :class="notice.tone === 'error' ? 'text-status-live' : 'text-content-primary'"
      >
        {{ notice.text }}
      </div>
    </Transition>
  </div>
</template>
