<script setup lang="ts">
import { computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { capture, collection } from '../../Services/NativeStudio'
import { defaultEffects, layerRect, type Effects } from '../../Services/SceneCollection'
import { useSourceStore } from '../../Stores/SourceStore'
import { useUiStore } from '../../Stores/UiStore'

const sources = useSourceStore()
const ui = useUiStore()
const visible = computed(() => collection.current.value.layers.filter((l) => l.visible))
const layer = computed(() => visible.value.find((l) => l.name === sources.selectedName))
const effects = computed(() => ({ ...defaultEffects, ...layer.value?.effects }))
const colors = ['brightness', 'contrast', 'saturation'] as const
const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
const edges = ['left', 'top', 'right', 'bottom'] as const
async function apply(next: Effects) {
  const item = layer.value
  if (!item || item.locked || capture.busy.value) return
  try {
    collection.transform(item.name, next)
    const update: Promise<void> = invoke('move_layer', {
      name: item.name,
      rect: layerRect(item),
      effects: next
    })
    capture.pendingTransforms.add(update)
    try {
      await update
    } finally {
      capture.pendingTransforms.delete(update)
    }
  } catch (e) {
    ui.reportError(e)
  }
}
function change(key: keyof Effects, event: Event) {
  const input = event.target as HTMLInputElement
  if (input.value === '' || !input.validity.valid) return
  void apply({ ...effects.value, [key]: input.valueAsNumber })
}
function select(event: Event) {
  sources.select((event.target as HTMLSelectElement).value)
}
</script>
<template>
  <div
    class="flex w-full shrink-0 flex-wrap items-center justify-center gap-2 bg-surface-panel px-2 py-1 text-xs"
  >
    <select
      class="max-w-36 rounded bg-surface-field p-1"
      aria-label="Layer"
      :value="layer?.name ?? ''"
      @change="select"
    >
      <option value="" disabled>Select layer</option>
      <option v-for="l in visible" :key="l.name" :value="l.name">{{ l.name }}</option>
    </select>
    <span v-if="!layer">Select a source to transform it</span>
    <span v-else-if="layer.locked">Locked</span>
    <template v-else>
      <label
        >Rotate
        <input
          type="number"
          class="w-16 rounded bg-surface-field p-1"
          min="-180"
          max="180"
          :value="effects.rotation"
          @change="change('rotation', $event)"
        />°</label
      >
      <label class="flex items-center gap-1"
        >Opacity
        <input
          type="range"
          min="0"
          max="100"
          class="w-20"
          :value="effects.opacity"
          @input="change('opacity', $event)"
        />{{ effects.opacity }}%</label
      >
      <span>Crop %</span>
      <label v-for="edge in edges" :key="edge" class="capitalize"
        >{{ edge }}
        <input
          type="number"
          class="w-12 rounded bg-surface-field p-1"
          min="0"
          :max="99 - effects[opposite[edge]]"
          :value="effects[edge]"
          @change="change(edge, $event)"
      /></label>
      <label
        >Key
        <select
          class="rounded bg-surface-field p-1"
          :value="effects.key"
          @change="apply({ ...effects, key: Number(($event.target as HTMLSelectElement).value) })"
        >
          <option value="0">Off</option>
          <option value="1">Green</option>
          <option value="2">Blue</option>
        </select></label
      >
      <label v-if="effects.key"
        >Strength
        <input
          type="range"
          min="0"
          max="100"
          class="w-16"
          :value="effects.strength"
          @input="change('strength', $event)"
      /></label>
      <label v-for="field in colors" :key="field" class="capitalize"
        >{{ field }}
        <input
          type="number"
          class="w-16 rounded bg-surface-field p-1"
          :min="field === 'brightness' ? -100 : 0"
          :max="field === 'brightness' ? 100 : 200"
          :value="effects[field]"
          @change="change(field, $event)"
      /></label>
      <button class="rounded bg-surface-hover px-2 py-1" @click="apply(defaultEffects)">
        Reset effects
      </button>
    </template>
  </div>
</template>
