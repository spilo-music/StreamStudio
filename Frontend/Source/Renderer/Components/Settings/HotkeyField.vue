<script setup lang="ts">
import InputText from 'primevue/inputtext'
import { formatHotkey } from '@Renderer/Services/HotkeyFormatter'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<string>({ required: true })

function capture(event: KeyboardEvent): void {
  event.preventDefault()
  if (event.key === 'Backspace' || event.key === 'Delete') {
    model.value = ''
    return
  }
  const combo = formatHotkey(event)
  if (combo !== null) {
    model.value = combo
  }
}
</script>

<template>
  <InputText
    :model-value="model"
    readonly
    fluid
    :placeholder="t('Press keys, Backspace to clear')"
    @keydown="capture"
  />
</template>
