<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { ref } from 'vue'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const sceneStore = useSceneStore()
const ui = useUiStore()
const name = ref(suggestedName())
const submitting = ref(false)

function suggestedName(): string {
  const taken = new Set(sceneStore.scenes.map((scene) => scene.name))
  let index = sceneStore.scenes.length + 1
  while (taken.has(`Scene ${String(index)}`)) {
    index += 1
  }
  return `Scene ${String(index)}`
}

async function submit(): Promise<void> {
  const trimmed = name.value.trim()
  if (trimmed === '' || submitting.value) {
    return
  }
  submitting.value = true
  const created = await sceneStore.create(trimmed)
  submitting.value = false
  if (created) {
    ui.closeDialog()
  }
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Add Scene')"
    :draggable="false"
    :style="{ width: '24rem' }"
    @update:visible="ui.closeDialog()"
  >
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <InputText v-model="name" fluid autofocus autocomplete="off" :aria-label="t('Scene name')" />
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
        <Button type="submit" :label="t('Add')" :disabled="name.trim() === '' || submitting" />
      </div>
    </form>
  </Dialog>
</template>
