<script setup lang="ts">
import { ImageKind } from '../../Services/SceneCollection'
import { Crop, Layers2, Move3d, SlidersHorizontal } from 'lucide-vue-next'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { storeToRefs } from 'pinia'
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { Component } from 'vue'
import type { JsonValue, PropertyDefinition } from '@Protocol/ProtocolTypes'
import PropertyField from '@Renderer/Components/Sources/PropertyField.vue'
import { controllerPromotion } from '@Renderer/Services/PropertyDependencies'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { useConnectionStore } from '@Renderer/Stores/ConnectionStore'
import { useMotion } from '@Renderer/Services/UseMotion'
import { useSceneStore } from '@Renderer/Stores/SceneStore'
import { useSourceStore } from '@Renderer/Stores/SourceStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const GroupIcons: Record<string, Component> = {
  Source: SlidersHorizontal,
  Transform: Move3d,
  Crop,
  Blending: Layers2
}

const ui = useUiStore()
const connection = useConnectionStore()
const motion = useMotion()
const { activeSceneName } = storeToRefs(useSceneStore())
const sceneName = activeSceneName.value ?? ''
const sourceName = ui.propertiesSource ?? ''

const loading = ref(true)
const kind = ref('')
const definitions = shallowRef<PropertyDefinition[]>([])
const draft = shallowRef<Record<string, JsonValue>>({})
const saved = shallowRef<Record<string, JsonValue>>({})
const group = ref('Source')

const groups = computed(() => [...new Set(definitions.value.map((definition) => definition.group))])

function sameValue(left: JsonValue | undefined, right: JsonValue | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

function isShown(definition: PropertyDefinition): boolean {
  return (
    definition.showWhenKey === '' ||
    sameValue(draft.value[definition.showWhenKey], definition.showWhenValue)
  )
}

const visibleDefinitions = computed(() =>
  definitions.value.filter(
    (definition) => definition.group === group.value && !definition.hidden && isShown(definition)
  )
)

function asRecord(values: JsonValue): Record<string, JsonValue> {
  return typeof values === 'object' && values !== null && !Array.isArray(values)
    ? { ...values }
    : {}
}

const loadingLogo = ref(false)
async function selectLogo(event: Event) {
  const element = event.target as HTMLInputElement
  const file = element.files?.[0]
  if (!file || loadingLogo.value) return
  loadingLogo.value = true
  try {
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      file.size > 8 * 1024 * 1024
    )
      throw new Error('Choose a PNG, JPEG or WebP up to 8 MB.')
    const bitmap = await createImageBitmap(file)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 40
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Image decoder unavailable')
      const scale = 40 / Math.max(bitmap.width, bitmap.height)
      const w = bitmap.width * scale,
        h = bitmap.height * scale
      ctx.drawImage(bitmap, (40 - w) / 2, (40 - h) / 2, w, h)
      await setValue('value', canvas.toDataURL('image/png'))
    } finally {
      bitmap.close()
    }
  } catch (e) {
    ui.reportError(e)
  } finally {
    loadingLogo.value = false
    element.value = ''
  }
}

function pickFile(): Promise<string | null> {
  return connection.services.desktop.pickFile()
}

async function load(): Promise<void> {
  try {
    const details = await connection.services.ipcClient.request('Source.GetProperties', {
      sceneName,
      sourceName
    })
    kind.value = details.kind
    definitions.value = details.definitions
    saved.value = asRecord(details.values)
    draft.value = { ...saved.value }
    group.value = groups.value[0] ?? 'Source'
  } catch (error) {
    ui.reportError(error)
    ui.closeDialog()
  } finally {
    loading.value = false
  }
}

async function reloadDefinitions(): Promise<void> {
  try {
    const details = await connection.services.ipcClient.request('Source.GetProperties', {
      sceneName,
      sourceName
    })
    definitions.value = details.definitions
  } catch (error) {
    ui.reportError(error)
  }
}

function resetToDefaults(): void {
  const defaults: Record<string, JsonValue> = {}
  for (const definition of definitions.value) {
    defaults[definition.key] = definition.defaultValue
  }
  draft.value = defaults
}

async function apply(): Promise<boolean> {
  if (loadingLogo.value) return false
  const changed: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(draft.value)) {
    if (!sameValue(value, saved.value[key])) {
      changed[key] = value
    }
  }
  if (Object.keys(changed).length === 0) {
    return true
  }
  try {
    const response = await connection.services.ipcClient.request('Source.SetProperties', {
      sceneName,
      sourceName,
      values: changed
    })
    saved.value = asRecord(response.values)
    draft.value = { ...saved.value }
    await reloadDefinitions()
    void useSourceStore().refreshLayout()
    return true
  } catch (error) {
    ui.reportError(error)
    return false
  }
}

async function accept(): Promise<void> {
  if (await apply()) {
    ui.closeDialog()
  }
}

let setValueToken = 0

async function setValue(key: string, value: JsonValue): Promise<void> {
  draft.value = { ...draft.value, [key]: value }
  const definition = definitions.value.find((candidate) => candidate.key === key)
  if (definition?.type !== 'List') {
    return
  }
  const values: Record<string, JsonValue> = { [key]: value }
  const promoted = controllerPromotion(key, definitions.value, draft.value)
  if (promoted !== null) {
    values[promoted.key] = promoted.value
    draft.value = { ...draft.value, [promoted.key]: promoted.value }
  }
  setValueToken += 1
  const token = setValueToken
  try {
    const response = await connection.services.ipcClient.request('Source.SetProperties', {
      sceneName,
      sourceName,
      values
    })
    if (token !== setValueToken) {
      return
    }
    const pendingOthers: Record<string, JsonValue> = {}
    for (const [draftKey, draftValue] of Object.entries(draft.value)) {
      if (!(draftKey in values) && !sameValue(draftValue, saved.value[draftKey])) {
        pendingOthers[draftKey] = draftValue
      }
    }
    saved.value = asRecord(response.values)
    draft.value = { ...saved.value, ...pendingOthers }
    await reloadDefinitions()
  } catch (error) {
    if (token === setValueToken) {
      ui.reportError(error)
    }
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Properties for “{name}”', { name: sourceName })"
    :draggable="false"
    :style="{ width: '60rem' }"
    :pt="{ content: { class: '!p-0' } }"
    @update:visible="ui.closeDialog()"
  >
    <div class="flex h-[min(34rem,64vh)]">
      <nav class="flex w-44 shrink-0 flex-col gap-0.5 px-3 py-2">
        <button
          v-for="name in groups"
          :key="name"
          class="list-row"
          :class="group === name ? 'list-row-active' : 'text-content-secondary'"
          @click="group = name"
        >
          <component :is="GroupIcons[name] ?? SlidersHorizontal" :size="15" />
          {{ name }}
        </button>
      </nav>
      <div class="min-w-0 flex-1 overflow-y-auto px-4 py-2">
        <p
          v-if="!loading && (kind === 'window_capture' || kind === 'monitor_capture')"
          class="p-6 text-center text-content-muted"
        >
          Choose the capture target in Stream Preview. Window selections expire when you leave the
          scene.
        </p>
        <p v-if="loading" class="p-6 text-center text-content-muted">
          {{ t('Loading properties...') }}
        </p>
        <Transition
          v-else
          :css="false"
          mode="out-in"
          @enter="(el, done) => motion.enterPage(el as Element, done)"
          @leave="(el, done) => motion.leavePage(el as Element, done)"
        >
          <div :key="group">
            <SettingsSection :title="group">
              <SettingsRow
                v-for="definition in visibleDefinitions"
                :key="definition.key"
                :label="definition.label"
                :hint="definition.description === '' ? undefined : definition.description"
              >
                <fieldset class="contents" :disabled="definition.disabled">
                  <div v-if="kind === ImageKind" class="flex items-center gap-2">
                    <img
                      v-if="typeof draft.value === 'string' && draft.value"
                      :src="draft.value"
                      width="40"
                      height="40"
                      alt="Logo"
                    />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      :disabled="loadingLogo"
                      aria-label="Logo"
                      @change="selectLogo"
                    />
                  </div>
                  <PropertyField
                    v-else
                    :model-value="draft[definition.key] ?? null"
                    :definition="definition"
                    :pick-file="pickFile"
                    @update:model-value="(value) => void setValue(definition.key, value)"
                  />
                </fieldset>
              </SettingsRow>
            </SettingsSection>
          </div>
        </Transition>
      </div>
    </div>
    <template #footer>
      <span class="mr-auto text-2xs text-content-muted">{{ kind }}</span>
      <Button
        text
        severity="secondary"
        :label="t('Defaults')"
        :disabled="loading"
        @click="resetToDefaults"
      />
      <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
      <Button label="OK" :disabled="loading" @click="accept" />
    </template>
  </Dialog>
</template>
