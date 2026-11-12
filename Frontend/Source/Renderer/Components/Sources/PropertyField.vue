<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed } from 'vue'
import type { JsonValue, PropertyDefinition, PropertyOption } from '@Protocol/ProtocolTypes'
import { t } from '@Renderer/Services/I18n'

const props = defineProps<{
  definition: PropertyDefinition
  pickFile: () => Promise<string | null>
}>()

const model = defineModel<JsonValue>({ required: true })

const suffix = computed(() =>
  props.definition.suffix === '' ? undefined : ` ${props.definition.suffix}`
)

const options = computed<PropertyOption[]>(() => {
  const known = props.definition.options
  const current = model.value
  const present = known.some((option) => option.value === current)
  if (present || current === '' || current === null) {
    return known
  }
  return [
    ...known,
    { value: current, label: typeof current === 'string' ? current : JSON.stringify(current) }
  ]
})

const colorValue = computed({
  get: () => (typeof model.value === 'string' ? model.value : '#000000'),
  set: (value: string) => {
    model.value = value.toUpperCase()
  }
})

const numberValue = computed({
  get: () => (typeof model.value === 'number' ? model.value : null),
  set: (value: number | null) => {
    if (value !== null) {
      model.value = value
    }
  }
})

const textValue = computed({
  get: () => (typeof model.value === 'string' ? model.value : ''),
  set: (value: string) => {
    model.value = value
  }
})

async function browse(): Promise<void> {
  const picked = await props.pickFile()
  if (picked !== null) {
    model.value = picked
  }
}
</script>

<template>
  <ToggleSwitch
    v-if="definition.type === 'Bool'"
    :model-value="model === true"
    @update:model-value="(value: boolean) => (model = value)"
  />
  <InputNumber
    v-else-if="definition.type === 'Int'"
    v-model="numberValue"
    fluid
    :min="definition.min"
    :max="definition.max"
    :step="definition.step"
    :suffix="suffix"
    :use-grouping="false"
  />
  <InputNumber
    v-else-if="definition.type === 'Float'"
    v-model="numberValue"
    fluid
    :min="definition.min"
    :max="definition.max"
    :step="definition.step"
    :suffix="suffix"
    :min-fraction-digits="0"
    :max-fraction-digits="3"
    :use-grouping="false"
  />
  <Textarea
    v-else-if="definition.type === 'Multiline'"
    v-model="textValue"
    fluid
    auto-resize
    rows="4"
  />
  <div v-else-if="definition.type === 'Path'" class="flex w-full gap-2">
    <InputText v-model="textValue" class="flex-1" autocomplete="off" />
    <Button severity="secondary" :aria-label="t('Browse')" @click="browse">
      <FolderOpen :size="15" />
    </Button>
  </div>
  <div v-else-if="definition.type === 'Color'" class="flex w-full items-center gap-2">
    <input
      v-model="colorValue"
      type="color"
      class="h-8 w-12 shrink-0 cursor-pointer rounded-md bg-surface-field p-1"
      :aria-label="definition.label"
    />
    <InputText v-model="textValue" class="flex-1" autocomplete="off" maxlength="7" />
  </div>
  <Select
    v-else-if="definition.type === 'List'"
    v-model="model"
    fluid
    option-label="label"
    option-value="value"
    :options="options"
    :filter="options.length > 8"
    :overlay-style="{ maxWidth: '28rem' }"
    :aria-label="definition.label"
  />
  <InputText v-else v-model="textValue" fluid autocomplete="off" />
</template>
