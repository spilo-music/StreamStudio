<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { computed, ref, watch } from 'vue'
import { SourceCatalog, findSourceKind } from '@Renderer/Models/SourceCatalog'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'

const sourceStore = useSourceStore()
const ui = useUiStore()
const kind = ref(SourceCatalog[0]?.kind ?? 'monitor_capture')
const name = ref('')
const submitting = ref(false)

const suggestedName = computed(() => {
  const label = findSourceKind(kind.value).label
  const taken = new Set(sourceStore.entries.map((entry) => entry.name))
  if (!taken.has(label)) {
    return label
  }
  let index = 2
  while (taken.has(`${label} ${String(index)}`)) {
    index += 1
  }
  return `${label} ${String(index)}`
})

watch(
  suggestedName,
  (value, previous) => {
    if (name.value === '' || name.value === previous) {
      name.value = value
    }
  },
  { immediate: true }
)

async function submit(): Promise<void> {
  const trimmed = name.value.trim()
  if (trimmed === '' || submitting.value) {
    return
  }
  submitting.value = true
  const added = await sourceStore.add(kind.value, trimmed)
  submitting.value = false
  if (added) {
    ui.openSourceProperties(trimmed)
  }
}
</script>

<template>
  <Dialog
    visible
    modal
    header="Add Source"
    :draggable="false"
    :style="{ width: '32rem' }"
    @update:visible="ui.closeDialog()"
  >
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <div class="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Source type">
        <button
          v-for="entry in SourceCatalog"
          :key="entry.kind"
          type="button"
          role="radio"
          :aria-checked="kind === entry.kind"
          class="list-row"
          :class="kind === entry.kind ? 'list-row-active' : 'bg-surface-raised'"
          @click="kind = entry.kind"
        >
          <component :is="entry.icon" :size="15" class="shrink-0" />
          <span class="truncate">{{ entry.label }}</span>
        </button>
      </div>
      <InputText v-model="name" fluid autofocus autocomplete="off" aria-label="Source name" />
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" label="Cancel" @click="ui.closeDialog()" />
        <Button type="submit" label="Add" :disabled="name.trim() === '' || submitting" />
      </div>
    </form>
  </Dialog>
</template>
