<script setup lang="ts">
import { supportedSourceKinds } from '@Renderer/Services/SceneCollection'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { computed, ref, watch } from 'vue'
import Select from 'primevue/select'
import {
  SceneSourceKind,
  SourceCatalog,
  XboxSourceKind,
  findSourceKind
} from '@Renderer/Models/SourceCatalog'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { useXboxStore } from '@Renderer/Stores/XboxStore'
import { t } from '@Renderer/Services/I18n'

const sourceStore = useSourceStore()
const ui = useUiStore()
const xbox = useXboxStore()
const sceneStore = useSceneStore()
const nestedScene = ref('')
const xboxConsole = ref('')
const xboxQuality = ref<720 | 1080>(1080)
const xboxEnhance = ref('light')
const enhanceOptions = [
  { label: t('Sharper picture: light (recommended)'), value: 'light' },
  { label: t('Sharper picture: strong'), value: 'strong' },
  { label: t('Sharper picture: off'), value: 'off' }
]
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

const isScene = computed(() => kind.value === SceneSourceKind)
const sceneOptions = computed(() => {
  const taken = new Set(sourceStore.entries.map((entry) => entry.name))
  return sceneStore.scenes
    .filter((scene) => !scene.isActive && !taken.has(scene.name))
    .map((scene) => ({ label: scene.name, value: scene.name }))
})

watch(
  sceneOptions,
  (options) => {
    if (nestedScene.value === '' || !options.some((option) => option.value === nestedScene.value)) {
      nestedScene.value = options[0]?.value ?? ''
    }
  },
  { immediate: true }
)

const canSubmit = computed(() => {
  if (submitting.value) {
    return false
  }
  if (isScene.value) {
    return nestedScene.value !== ''
  }
  return name.value.trim() !== '' && (!isXbox.value || xboxConsole.value !== '')
})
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
  if (isScene.value) {
    if (nestedScene.value === '' || submitting.value) {
      return
    }
    submitting.value = true
    const addedScene = await sourceStore.add(SceneSourceKind, nestedScene.value)
    submitting.value = false
    if (addedScene) {
      ui.closeDialog()
    }
    return
  }
  const trimmed = name.value.trim()
  if (trimmed === '' || submitting.value) {
    return
  }
  submitting.value = true
  if (isXbox.value) {
    const addedXbox = await sourceStore.addXbox(
      trimmed,
      xboxConsole.value,
      xboxQuality.value,
      xboxEnhance.value
    )
    submitting.value = false
    if (addedXbox) {
      ui.closeDialog()
    }
    return
  }
  const added = await sourceStore.add(kind.value, trimmed)
  submitting.value = false
  if (added) {
    if (kind.value === 'monitor_capture' || kind.value === 'window_capture') {
      ui.closeDialog()
      ui.notify('Choose the capture target in Stream Preview.')
    } else ui.openSourceProperties(trimmed)
  }
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Add Source')"
    :draggable="false"
    :style="{ width: '32rem' }"
    @update:visible="ui.closeDialog()"
  >
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <div class="grid grid-cols-2 gap-1.5" role="radiogroup" :aria-label="t('Source type')">
        <button
          v-for="entry in SourceCatalog"
          :key="entry.kind"
          type="button"
          role="radio"
          :disabled="!supportedSourceKinds.includes(entry.kind)"
          :title="supportedSourceKinds.includes(entry.kind) ? undefined : 'Unavailable on macOS'"
          class="list-row disabled:cursor-not-allowed disabled:opacity-40"
          :aria-checked="kind === entry.kind"
          :class="kind === entry.kind ? 'list-row-active' : 'bg-surface-raised'"
          @click="kind = entry.kind"
        >
          <component :is="entry.icon" :size="15" class="shrink-0" />
          <span class="truncate">{{ t(entry.label) }}</span>
        </button>
      </div>
      <div v-if="isScene" class="flex flex-col gap-2.5">
        <p v-if="sceneOptions.length === 0" class="text-content-muted">
          {{
            t(
              'There is no other scene to add. Create another scene first, or the other scenes are already in this one.'
            )
          }}
        </p>
        <template v-else>
          <p class="text-content-muted">
            {{ t('The chosen scene is shown inside this one, with all its sources and sound.') }}
          </p>
          <Select
            v-model="nestedScene"
            :options="sceneOptions"
            option-label="label"
            option-value="value"
            fluid
            :aria-label="t('Scene')"
          />
        </template>
      </div>
      <InputText
        v-else
        v-model="name"
        fluid
        autofocus
        autocomplete="off"
        :aria-label="t('Source name')"
      />
      <div v-if="isXbox" class="flex flex-col gap-2.5">
        <p v-if="!xbox.linked" class="text-content-muted">
          {{ t('Sign in with your Microsoft account first: Settings, Xbox.') }}
        </p>
        <p v-else-if="consoleOptions.length === 0" class="text-content-muted">
          {{ t('No consoles were found on your account. Check Settings, Xbox.') }}
        </p>
        <template v-else>
          <Select
            v-model="xboxConsole"
            :options="consoleOptions"
            option-label="label"
            option-value="value"
            fluid
            :aria-label="t('Console')"
          />
          <Select
            v-model="xboxQuality"
            :options="qualityOptions"
            option-label="label"
            option-value="value"
            fluid
            :aria-label="t('Quality')"
          />
          <Select
            v-model="xboxEnhance"
            :options="enhanceOptions"
            option-label="label"
            option-value="value"
            fluid
            :aria-label="t('Sharpening')"
          />
        </template>
      </div>
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
        <Button type="submit" :label="t('Add')" :disabled="!canSubmit" />
      </div>
    </form>
  </Dialog>
</template>
