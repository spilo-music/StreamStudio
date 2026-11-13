<script setup lang="ts">
import { Clapperboard, Minus, Pencil, Plus, Trash2 } from 'lucide-vue-next'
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
      <li v-for="scene in scenes" :key="scene.name">
        <button
          class="list-row"
          :class="scene.isActive ? 'list-row-active' : ''"
          @click="sceneStore.activate(scene.name)"
          @contextmenu.prevent="openMenu($event, scene.name)"
        >
          <span class="truncate">{{ scene.name }}</span>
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
