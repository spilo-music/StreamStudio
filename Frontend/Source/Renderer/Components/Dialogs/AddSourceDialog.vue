<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import { SourceCatalog, XboxSourceKind, findSourceKind } from '@Renderer/Models/SourceCatalog'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { useXboxStore } from '@Renderer/Stores/XboxStore'

const sourceStore = useSourceStore()
const ui = useUiStore()
const xbox = useXboxStore()
const xboxConsole = ref('')
const xboxQuality = ref<720 | 1080>(1080)
const qualityOptions = [
  { label: '1080p (best picture)', value: 1080 },
  { label: '720p (lighter on the network)', value: 720 }
]
const isXbox = computed(() => kind.value === XboxSourceKind)
const consoleOptions = computed(() =>
  xbox.consoles.map((entry) => ({ label: entry.name, value: entry.id }))
)

watch(
  consoleOptions,
  (options) => {
    if (xboxConsole.value === '' || !options.some((option) => option.value === xboxConsole.value)) {
      xboxConsole.value = options[0]?.value ?? ''
    }
  },
  { immediate: true }
)

const canSubmit = computed(
  () => name.value.trim() !== '' && !submitting.value && (!isXbox.value || xboxConsole.value !== '')
)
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
  if (isXbox.value) {
    const addedXbox = await sourceStore.addXbox(trimmed, xboxConsole.value, xboxQuality.value)
    submitting.value = false
    if (addedXbox) {
      ui.closeDialog()
    }
    return
  }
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
      <div v-if="isXbox" class="flex flex-col gap-2.5">
        <p v-if="!xbox.linked" class="text-content-muted">
          Sign in with your Microsoft account first: Settings, Xbox.
        </p>
        <p v-else-if="consoleOptions.length === 0" class="text-content-muted">
          No consoles were found on your account. Check Settings, Xbox.
        </p>
        <template v-else>
          <Select
            v-model="xboxConsole"
            :options="consoleOptions"
            option-label="label"
            option-value="value"
            fluid
            aria-label="Console"
          />
          <Select
            v-model="xboxQuality"
            :options="qualityOptions"
            option-label="label"
            option-value="value"
            fluid
            aria-label="Quality"
          />
        </template>
      </div>
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" label="Cancel" @click="ui.closeDialog()" />
        <Button type="submit" label="Add" :disabled="!canSubmit" />
      </div>
    </form>
  </Dialog>
</template>
