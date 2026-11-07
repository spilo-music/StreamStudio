<script setup lang="ts">
import ContextMenu from 'primevue/contextmenu'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref } from 'vue'
import type { ContextMenuEntry } from '@Renderer/Models/ContextMenuModel'

const props = defineProps<{ entries: ContextMenuEntry[] }>()

const menu = ref<InstanceType<typeof ContextMenu> | null>(null)

const model = computed<MenuItem[]>(() =>
  props.entries.map((entry) => {
    const item: MenuItem = { data: entry.icon }
    if (entry.label !== undefined) {
      item.label = entry.label
    }
    if (entry.disabled === true) {
      item.disabled = true
    }
    if (entry.separator === true) {
      item.separator = true
    }
    if (entry.danger === true) {
      item.class = 'context-danger'
    }
    const run = entry.command
    if (run !== undefined) {
      item.command = () => {
        run()
      }
    }
    return item
  })
)

function show(event: MouseEvent): void {
  menu.value?.show(event)
}

defineExpose({ show })
</script>

<template>
  <ContextMenu ref="menu" :model="model">
    <template #item="{ item, props: slotProps }">
      <a v-bind="slotProps.action" class="flex items-center gap-2.5 px-3 py-2">
        <component :is="item.data as object" v-if="item.data" :size="14" />
        <span class="flex-1">{{ item.label }}</span>
      </a>
    </template>
  </ContextMenu>
</template>
