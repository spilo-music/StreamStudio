<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import { ref } from 'vue'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const sourceStore = useSourceStore()
const ui = useUiStore()
const original = ui.renamingSource ?? ''
const name = ref(original)
const submitting = ref(false)

async function submit(): Promise<void> {
  const trimmed = name.value.trim()
  if (trimmed === '' || submitting.value) {
    return
  }
  if (trimmed === original) {
    ui.closeDialog()
    return
  }
  submitting.value = true
  const renamed = await sourceStore.rename(original, trimmed)
  submitting.value = false
  if (renamed) {
    ui.closeDialog()
  }
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Rename Source')"
    :draggable="false"
    :style="{ width: '24rem' }"
    @update:visible="ui.closeDialog()"
  >
    <form class="flex flex-col gap-4" @submit.prevent="submit">
      <InputText v-model="name" fluid autofocus autocomplete="off" :aria-label="t('Source name')" />
      <div class="flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
        <Button type="submit" :label="t('Rename')" :disabled="name.trim() === '' || submitting" />
      </div>
    </form>
  </Dialog>
</template>
