<script setup lang="ts">
import { collection, updateScenes, capture } from '@Renderer/Services/NativeStudio'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import {
  Copy,
  Layers,
  FolderPlus,
  Undo2,
  Redo2,
  Clapperboard,
  Minus,
  Pencil,
  Plus,
  Trash2
} from 'lucide-vue-next'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import ItemContextMenu from '@Renderer/Components/Common/ItemContextMenu.vue'
import WidgetCard from '@Renderer/Components/Common/WidgetCard.vue'
import type { ContextMenuEntry } from '@Renderer/Models/ContextMenuModel'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const sceneStore = useSceneStore()
const ui = useUiStore()
const motion = useMotion()
const { scenes, activeSceneName, transition } = storeToRefs(sceneStore)
const transitionOptions = computed(() => [
  { label: t('Cut'), value: 'cut' },
  { label: t('Fade'), value: 'fade' },
  { label: t('Slide'), value: 'slide' },
  { label: t('Swipe'), value: 'swipe' }
])

function changeKind(kind: string): void {
  void sceneStore.setTransition(kind, transition.value.durationMs)
}

function changeDuration(value: number | null): void {
  if (value !== null) {
    void sceneStore.setTransition(
      transition.value.kind,
      Math.min(5000, Math.max(50, Math.round(value)))
    )
  }
}

const menu = ref<InstanceType<typeof ItemContextMenu> | null>(null)
const menuScene = ref<string | null>(null)
const dragging = ref<string | null>(null)
const dropIndex = ref<number | null>(null)

function startDrag(event: DragEvent, name: string): void {
  dragging.value = name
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
  const names = scenes.value.map((scene) => scene.name)
  const from = names.indexOf(name)
  if (from < 0) {
    return
  }
  names.splice(from, 1)
  names.splice(slot > from ? slot - 1 : slot, 0, name)
  void sceneStore.reorder(names)
}

const sources = useSourceStore()
const busy = computed(() => capture.busy.value || capture.active.value)
function edit(action: () => void) {
  try {
    updateScenes(action)
    void sources.refresh()
  } catch (error) {
    ui.reportError(error)
  }
}
const entries = computed<ContextMenuEntry[]>(() => [
  {
    label: t('Add Scene'),
    icon: Plus,
    command: () => {
      ui.openDialog('AddScene')
    }
  },
  {
    label: t('Rename'),
    icon: Pencil,
    command: () => {
      if (menuScene.value !== null) {
        ui.openRenameScene(menuScene.value)
      }
    }
  },
  {
    label: 'Duplicate scene',
    icon: Copy,
    disabled: busy.value,
    command: () => {
      if (menuScene.value !== null)
        edit(() => {
          collection.duplicate(menuScene.value ?? '')
        })
    }
  },
  {
    label: collection.current.value.overlays?.includes(menuScene.value ?? '')
      ? 'Detach overlay'
      : 'Overlay on active scene',
    icon: Layers,
    disabled: busy.value || menuScene.value === activeSceneName.value,
    command: () => {
      edit(() => {
        collection.toggleOverlay(menuScene.value ?? '')
      })
    }
  },
  {
    label: 'Group top layers into a scene',
    icon: FolderPlus,
    disabled: busy.value || menuScene.value !== activeSceneName.value,
    command: () => {
      edit(() => {
        collection.groupGraphics()
      })
    }
  },
  {
    label: 'Undo edit',
    icon: Undo2,
    disabled: busy.value || !collection.canUndo.value,
    command: () => {
      edit(() => {
        collection.undo()
      })
    }
  },
  {
    label: 'Redo edit',
    icon: Redo2,
    disabled: busy.value || !collection.canRedo.value,
    command: () => {
      edit(() => {
        collection.undo(true)
      })
    }
  },
  { separator: true },
  {
    label: t('Delete'),
    icon: Trash2,
    danger: true,
    disabled: scenes.value.length < 2,
    command: () => {
      if (menuScene.value !== null) {
        void sceneStore.remove(menuScene.value)
      }
    }
  }
])

function openMenu(event: MouseEvent, sceneName: string): void {
  menuScene.value = sceneName
  menu.value?.show(event)
}

function removeActive(): void {
  if (activeSceneName.value !== null) {
    void sceneStore.remove(activeSceneName.value)
  }
}
</script>

<template>
  <WidgetCard :title="t('Scenes')" :icon="Clapperboard">
    <template #actions>
      <Button
        text
        size="small"
        severity="secondary"
        :aria-label="t('Remove Scene')"
        :disabled="activeSceneName === null || scenes.length < 2"
        @click="removeActive"
      >
        <Minus :size="15" />
      </Button>
      <Button
        text
        size="small"
        severity="secondary"
        :aria-label="t('Add Scene')"
        @click="ui.openDialog('AddScene')"
      >
        <Plus :size="15" />
      </Button>
    </template>
    <TransitionGroup
      v-if="scenes.length > 0"
      tag="ul"
      :css="false"
      class="flex flex-col gap-0.5 px-2 pb-2"
      @enter="(el, done) => motion.enterItem(el as Element, done)"
      @leave="(el, done) => motion.leaveItem(el as Element, done)"
    >
      <li
        v-for="(scene, index) in scenes"
        :key="scene.name"
        class="relative"
        draggable="true"
        @dragstart="startDrag($event, scene.name)"
        @dragover="overRow($event, index)"
        @dragend="endDrag"
        @drop.prevent="drop"
      >
        <span
          v-if="dropIndex === index && dragging !== null && dragging !== scene.name"
          class="pointer-events-none absolute inset-x-1 -top-px z-10 h-0.5 rounded-full bg-primary"
        />
        <span
          v-if="
            dropIndex === scenes.length && index === scenes.length - 1 && dragging !== scene.name
          "
          class="pointer-events-none absolute inset-x-1 -bottom-px z-10 h-0.5 rounded-full bg-primary"
        />
        <button
          class="list-row"
          :class="[
            scene.isActive ? 'list-row-active' : '',
            dragging === scene.name ? 'opacity-40' : ''
          ]"
          @click="sceneStore.activate(scene.name)"
          @contextmenu.prevent="openMenu($event, scene.name)"
        >
          <span class="truncate">{{ scene.name }}</span>
          <Layers
            v-if="collection.current.value.overlays?.includes(scene.name)"
            :size="13"
            aria-label="Overlay on active scene"
          />
        </button>
      </li>
    </TransitionGroup>
    <p v-else class="p-4 text-center text-content-muted">{{ t('No scenes') }}</p>
    <ItemContextMenu ref="menu" :entries="entries" />
    <template #footer>
      <span class="shrink-0 px-1 text-2xs text-content-muted">{{ t('Transition') }}</span>
      <Select
        class="mixer-select min-w-0 flex-1"
        size="small"
        option-label="label"
        option-value="value"
        :options="transitionOptions"
        :model-value="transition.kind"
        :aria-label="t('Scene transition')"
        @update:model-value="changeKind"
      />
      <InputNumber
        v-if="transition.kind !== 'cut'"
        class="mixer-offset"
        size="small"
        suffix=" ms"
        :model-value="transition.durationMs"
        :min="50"
        :max="5000"
        :step="50"
        :aria-label="t('Transition length')"
        @update:model-value="changeDuration"
      />
    </template>
  </WidgetCard>
</template>
