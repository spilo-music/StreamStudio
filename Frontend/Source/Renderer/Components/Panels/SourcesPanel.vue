<script setup lang="ts">
import {
  Copy,
  ClipboardPaste,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Eye,
  EyeOff,
  Layers,
  Lock,
  LockOpen,
  Minus,
  Pencil,
  Plus,
  Settings2,
  Trash2
} from 'lucide-vue-next'
import { collection, capture, updateScenes } from '@Renderer/Services/NativeStudio'
import Button from 'primevue/button'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import ItemContextMenu from '@Renderer/Components/Common/ItemContextMenu.vue'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import type { ContextMenuEntry } from '@Renderer/Models/ContextMenuModel'
import { findSourceKind } from '@Renderer/Models/SourceCatalog'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const sourceStore = useSourceStore()
const ui = useUiStore()
const motion = useMotion()
const { entries, selectedName, selected } = storeToRefs(sourceStore)
const { activeSceneName } = storeToRefs(useSceneStore())

const menu = ref<InstanceType<typeof ItemContextMenu> | null>(null)
const dragging = ref<string | null>(null)
const dropIndex = ref<number | null>(null)

function startDrag(event: DragEvent, name: string): void {
  dragging.value = name
  sourceStore.select(name)
  if (event.dataTransfer !== null) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', name)
  }
}

function overRow(event: DragEvent, index: number): void {
  if (dragging.value === null) {
    return
  }
  event.preventDefault()
  const row = event.currentTarget as HTMLElement
  const bounds = row.getBoundingClientRect()
  dropIndex.value = event.clientY < bounds.top + bounds.height / 2 ? index : index + 1
}

function endDrag(): void {
  dragging.value = null
  dropIndex.value = null
}

function drop(): void {
  const name = dragging.value
  const slot = dropIndex.value
  endDrag()
  if (name === null || slot === null) {
    return
  }
  const names = entries.value.map((entry) => entry.name)
  const from = names.indexOf(name)
  if (from < 0) {
    return
  }
  names.splice(from, 1)
  names.splice(slot > from ? slot - 1 : slot, 0, name)
  void sourceStore.reorder(names)
}

const blocked = computed(() => capture.active.value || capture.busy.value)
function copy() {
  try {
    collection.copyLayers(sourceStore.selection)
  } catch (error) {
    ui.reportError(error)
  }
}
async function pasteSources() {
  try {
    let names: string[] = []
    updateScenes(() => {
      names = collection.pasteLayers()
    })
    await sourceStore.refresh()
    sourceStore.select(null)
    for (const name of names) sourceStore.select(name, true)
  } catch (error) {
    ui.reportError(error)
  }
}
function shortcuts(event: KeyboardEvent) {
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    (!event.metaKey && !event.ctrlKey)
  )
    return
  const key = event.key.toLowerCase()
  if (!['c', 'v', 'a'].includes(key)) return
  event.preventDefault()
  event.stopPropagation()
  if (key === 'c') copy()
  else if (key === 'v') void pasteSources()
  else {
    sourceStore.select(null)
    for (const entry of entries.value) sourceStore.select(entry.name, true)
  }
}
const menuEntries = computed<ContextMenuEntry[]>(() => {
  const target = selected.value
  return [
    {
      label: 'Copy sources',
      icon: Copy,
      disabled: target === undefined,
      command: copy
    },
    {
      label: 'Paste sources',
      icon: ClipboardPaste,
      disabled: blocked.value || !collection.hasClipboard.value,
      command: () => {
        void pasteSources()
      }
    },
    {
      label: t('Properties'),
      icon: Settings2,
      disabled: target === undefined,
      command: () => {
        if (target !== undefined) {
          ui.openSourceProperties(target.name)
        }
      }
    },
    {
      label: target?.visible === false ? t('Show') : t('Hide'),
      icon: target?.visible === false ? Eye : EyeOff,
      disabled: target === undefined,
      command: () => {
        if (target !== undefined) {
          void sourceStore.toggleVisible(target.name)
        }
      }
    },
    {
      label: target?.locked === true ? t('Unlock') : t('Lock'),
      icon: target?.locked === true ? LockOpen : Lock,
      disabled: target === undefined,
      command: () => {
        if (target !== undefined) {
          void sourceStore.toggleLocked(target.name)
        }
      }
    },
    {
      label: t('Rename'),
      icon: Pencil,
      disabled: target === undefined,
      command: () => {
        if (target !== undefined) {
          ui.openRenameSource(target.name)
        }
      }
    },
    { separator: true },
    {
      label: t('Move Up'),
      icon: ArrowUp,
      disabled: target === undefined || entries.value[0]?.name === target.name,
      command: () => {
        if (target !== undefined) {
          void sourceStore.move(target.name, 'up')
        }
      }
    },
    {
      label: t('Move Down'),
      icon: ArrowDown,
      disabled:
        target === undefined || entries.value[entries.value.length - 1]?.name === target.name,
      command: () => {
        if (target !== undefined) {
          void sourceStore.move(target.name, 'down')
        }
      }
    },
    {
      label: t('Move to Top'),
      icon: ArrowUpToLine,
      disabled: target === undefined || entries.value[0]?.name === target.name,
      command: () => {
        if (target !== undefined) {
          void sourceStore.move(target.name, 'top')
        }
      }
    },
    {
      label: t('Move to Bottom'),
      icon: ArrowDownToLine,
      disabled:
        target === undefined || entries.value[entries.value.length - 1]?.name === target.name,
      command: () => {
        if (target !== undefined) {
          void sourceStore.move(target.name, 'bottom')
        }
      }
    },
    { separator: true },
    {
      label: t('Add Source'),
      icon: Plus,
      command: () => {
        ui.openDialog('AddSource')
      }
    },
    {
      label: t('Delete'),
      icon: Trash2,
      danger: true,
      disabled: target === undefined,
      command: () => {
        void sourceStore.removeSelected()
      }
    }
  ]
})

function openMenu(event: MouseEvent, name: string): void {
  if (!sourceStore.selection.includes(name)) sourceStore.select(name)
  menu.value?.show(event)
}
</script>

<template>
  <div class="contents" @keydown="shortcuts">
    <WidgetCard :title="t('Sources')" :icon="Layers">
      <template #actions>
        <Button
          v-if="collection.hasClipboard.value"
          text
          size="small"
          severity="secondary"
          aria-label="Paste sources"
          :disabled="blocked"
          @click="pasteSources()"
          ><ClipboardPaste :size="15"
        /></Button>
        <Button
          text
          size="small"
          severity="secondary"
          :aria-label="t('Source Properties')"
          :disabled="selectedName === null"
          @click="ui.openSourceProperties(selectedName ?? '')"
        >
          <Settings2 :size="15" />
        </Button>
        <Button
          text
          size="small"
          severity="secondary"
          :aria-label="t('Remove Source')"
          :disabled="selectedName === null"
          @click="sourceStore.removeSelected()"
        >
          <Minus :size="15" />
        </Button>
        <Button
          text
          size="small"
          severity="secondary"
          :aria-label="t('Add Source')"
          :disabled="activeSceneName === null"
          @click="ui.openDialog('AddSource')"
        >
          <Plus :size="15" />
        </Button>
      </template>
      <TransitionGroup
        v-if="entries.length > 0"
        tag="ul"
        :css="false"
        class="flex flex-col gap-0.5 px-2 pb-2"
        @enter="(el, done) => motion.enterItem(el as Element, done)"
        @leave="(el, done) => motion.leaveItem(el as Element, done)"
      >
        <li
          v-for="(entry, index) in entries"
          :key="entry.name"
          class="relative"
          draggable="true"
          @dragstart="startDrag($event, entry.name)"
          @dragover="overRow($event, index)"
          @dragend="endDrag"
          @drop.prevent="drop"
        >
          <span
            v-if="dropIndex === index && dragging !== null && dragging !== entry.name"
            class="pointer-events-none absolute inset-x-1 -top-px z-10 h-0.5 rounded-full bg-primary"
          />
          <span
            v-if="
              dropIndex === entries.length &&
              index === entries.length - 1 &&
              dragging !== entry.name
            "
            class="pointer-events-none absolute inset-x-1 -bottom-px z-10 h-0.5 rounded-full bg-primary"
          />
          <div
            class="list-row cursor-default"
            tabindex="0"
            :class="[
              sourceStore.selection.includes(entry.name) ? 'list-row-active' : '',
              dragging === entry.name ? 'opacity-40' : ''
            ]"
            @click="
              sourceStore.select(entry.name, $event.metaKey || $event.ctrlKey || $event.shiftKey)
            "
            @dblclick="ui.openSourceProperties(entry.name)"
            @contextmenu.prevent="openMenu($event, entry.name)"
          >
            <component :is="findSourceKind(entry.kind).icon" :size="14" class="shrink-0" />
            <span class="flex-1 truncate" :class="entry.visible ? '' : 'text-content-muted'">{{
              entry.name
            }}</span>
            <Button
              text
              size="small"
              severity="secondary"
              :aria-label="entry.visible ? t('Hide') : t('Show')"
              @click.stop="sourceStore.toggleVisible(entry.name)"
            >
              <Eye v-if="entry.visible" :size="14" />
              <EyeOff v-else :size="14" />
            </Button>
            <Button
              text
              size="small"
              severity="secondary"
              :aria-label="entry.locked ? t('Unlock') : t('Lock')"
              @click.stop="sourceStore.toggleLocked(entry.name)"
            >
              <Lock v-if="entry.locked" :size="14" />
              <LockOpen v-else :size="14" />
            </Button>
          </div>
        </li>
      </TransitionGroup>
      <div
        v-else
        class="flex flex-1 items-center justify-center p-4 text-center text-content-muted"
      >
        {{ activeSceneName === null ? t('Create a scene first') : t('No sources yet') }}
      </div>
      <ItemContextMenu ref="menu" :entries="menuEntries" />
    </WidgetCard>
  </div>
</template>
