<script setup lang="ts">
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import { AlertTriangle, XCircle } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import type { CategoryMatch } from '@Common/AccountContract'
import DestinationBadge from '@Renderer/Components/Common/DestinationBadge.vue'
import type { AppSettings, DestinationConfig } from '@Renderer/Models/SettingsModel'
import { infoFields, validateDestination } from '@Renderer/Services/Destinations'
import { blocking } from '@Renderer/Services/Preflight'
import type { PreflightIssue } from '@Renderer/Services/Preflight'
import { useAccountsStore } from '@Renderer/Stores/AccountsStore'
import { useOutputStore } from '@Renderer/Stores/OutputStore'
import { useSettingsStore } from '@Renderer/Stores/SettingsStore'
import { useUiStore } from '@Renderer/Stores/UiStore'
import { t } from '@Renderer/Services/I18n'

const settings = useSettingsStore()
const output = useOutputStore()
const ui = useUiStore()
const accounts = useAccountsStore()
const suggestions = ref<CategoryMatch[]>([])
let searchToken = 0
const draft = ref<AppSettings>(settings.snapshot())
const stage = ref<'form' | 'checking' | 'review'>('form')
const issues = ref<PreflightIssue[]>([])

const privacyOptions = [
  { label: t('Public'), value: 'public' },
  { label: t('Unlisted'), value: 'unlisted' },
  { label: t('Private'), value: 'private' }
]

const latencyOptions = [
  { label: t('Normal'), value: 'normal' },
  { label: t('Low (recommended)'), value: 'low' },
  { label: t('Ultra low (viewers cannot rewind)'), value: 'ultraLow' }
]

const destinations = computed(() => draft.value.stream.destinations)
const enabled = computed(() => destinations.value.filter((item) => item.enabled))

const problems = computed(() => {
  const found = new Map<string, string>()
  for (const destination of enabled.value) {
    const problem = validateDestination(destination, accounts.isLinked(destination.kind))
    if (!destination.key.trim() && !accounts.isLinked(destination.kind)) {
      found.set(destination.id, t('The stream key is missing'))
    } else if (problem !== null) {
      found.set(destination.id, problem)
    }
  }
  return found
})

const canStart = computed(() => enabled.value.length === 1 && problems.value.size === 0)

function has(
  destination: DestinationConfig,
  field: ReturnType<typeof infoFields>[number]
): boolean {
  return infoFields(destination.kind).includes(field)
}

async function search(query: string): Promise<void> {
  searchToken += 1
  const token = searchToken
  const found = await accounts.searchCategories(query)
  if (token === searchToken) {
    suggestions.value = found
  }
}

function pick(destination: DestinationConfig, match: CategoryMatch): void {
  destination.info.category = match.name
  destination.info.categoryId = match.id
}

function typed(destination: DestinationConfig, value: string): void {
  destination.info.category = value
  destination.info.categoryId = ''
}

const hasErrors = computed(() => blocking(issues.value))

async function start(): Promise<void> {
  if (!canStart.value || stage.value === 'checking') {
    return
  }
  if (!settings.replace(draft.value)) {
    ui.notify('Unable to save settings. Check available storage and try again.', 'error')
    return
  }
  stage.value = 'checking'
  issues.value = await output.preflight()
  if (issues.value.length === 0) {
    await goLive()
    return
  }
  stage.value = 'review'
}

async function goLive(): Promise<void> {
  ui.closeDialog()
  await output.startStream()
}
</script>

<template>
  <Dialog
    visible
    modal
    :header="t('Start streaming')"
    :draggable="false"
    :style="{ width: '36rem', maxWidth: '94vw' }"
    @update:visible="ui.closeDialog()"
  >
    <div v-if="stage === 'review'" class="flex flex-col gap-3">
      <p class="text-content-secondary">
        {{
          hasErrors
            ? t('Fix these before going live:')
            : t('Check these first. You can still go live if you are sure:')
        }}
      </p>
      <ul class="flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-1">
        <li
          v-for="issue in issues"
          :key="issue.id"
          class="flex gap-3 rounded-md bg-surface-raised p-3"
        >
          <XCircle
            v-if="issue.severity === 'error'"
            :size="18"
            class="mt-0.5 shrink-0 text-status-live"
          />
          <AlertTriangle v-else :size="18" class="mt-0.5 shrink-0 text-status-warning" />
          <div>
            <p class="font-medium">{{ issue.title }}</p>
            <p class="mt-0.5 text-2xs text-content-muted">{{ issue.detail }}</p>
          </div>
        </li>
      </ul>
      <div class="mt-1 flex justify-end gap-2">
        <Button text severity="secondary" :label="t('Back')" @click="stage = 'form'" />
        <Button v-if="!hasErrors" severity="danger" :label="t('Go Live anyway')" @click="goLive" />
      </div>
    </div>
    <div v-else-if="destinations.length === 0" class="py-4 text-center text-content-muted">
      {{ t('No destinations yet. Add Twitch, YouTube or a custom server in Settings, Streaming.') }}
    </div>
    <div v-else class="flex max-h-[60vh] flex-col gap-2 overflow-y-auto pr-1">
      <section
        v-for="destination in destinations"
        :key="destination.id"
        class="rounded-md bg-surface-raised p-3"
        :class="destination.enabled ? '' : 'opacity-60'"
      >
        <div class="flex items-center gap-2.5">
          <DestinationBadge :kind="destination.kind" />
          <span class="flex-1 truncate font-medium">{{ destination.name }}</span>
          <ToggleSwitch
            v-model="destination.enabled"
            :aria-label="`Stream to ${destination.name}`"
          />
        </div>
        <div v-if="destination.enabled" class="mt-3 flex flex-col gap-2.5">
          <label v-if="has(destination, 'title')" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{ t('Stream title') }}</span>
            <InputText v-model="destination.info.title" size="small" maxlength="140" fluid />
          </label>
          <label v-if="has(destination, 'category')" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{ t('Category') }}</span>
            <AutoComplete
              v-if="destination.kind === 'twitch' && accounts.isLinked('twitch')"
              :model-value="destination.info.category"
              :suggestions="suggestions"
              option-label="name"
              size="small"
              fluid
              :min-length="2"
              :placeholder="t('Search Twitch categories')"
              :delay="250"
              :pt="{ pcOverlay: { class: 'max-h-80' } }"
              @complete="search($event.query)"
              @update:model-value="typed(destination, typeof $event === 'string' ? $event : '')"
              @item-select="pick(destination, $event.value)"
            >
              <template #option="{ option }">
                <div class="flex items-center gap-2.5">
                  <img
                    v-if="option.imageUrl !== ''"
                    :src="option.imageUrl"
                    :alt="option.name"
                    width="36"
                    height="48"
                    loading="lazy"
                    decoding="async"
                    class="h-12 w-9 shrink-0 rounded-sm bg-surface-base object-cover"
                  />
                  <div v-else class="h-12 w-9 shrink-0 rounded-sm bg-surface-base" />
                  <span class="truncate">{{ option.name }}</span>
                </div>
              </template>
            </AutoComplete>
            <InputText
              v-else
              v-model="destination.info.category"
              size="small"
              maxlength="80"
              fluid
            />
          </label>
          <label v-if="has(destination, 'description')" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{ t('Description') }}</span>
            <Textarea
              v-model="destination.info.description"
              rows="2"
              auto-resize
              maxlength="1000"
              fluid
            />
          </label>
          <label v-if="has(destination, 'privacy')" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{ t('Visibility') }}</span>
            <Select
              v-model="destination.info.privacy"
              :options="privacyOptions"
              option-label="label"
              option-value="value"
              size="small"
              fluid
            />
          </label>
          <label v-if="has(destination, 'latency')" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{
              t('Latency, lower keeps YouTube closer to Twitch')
            }}</span>
            <Select
              v-model="destination.info.latency"
              :options="latencyOptions"
              option-label="label"
              option-value="value"
              size="small"
              fluid
            />
          </label>
          <label v-if="!accounts.isLinked(destination.kind)" class="flex flex-col gap-1">
            <span class="text-2xs text-content-muted">{{
              t('Stream key (kept in memory only)')
            }}</span>
            <Password
              v-model="destination.key"
              input-class="w-full"
              class="w-full"
              fluid
              toggle-mask
              size="small"
              :feedback="false"
              autocomplete="off"
            />
          </label>
          <p v-if="problems.get(destination.id)" class="text-2xs text-status-live">
            {{ problems.get(destination.id) }}
          </p>
        </div>
      </section>
    </div>
    <p
      v-if="stage !== 'review' && destinations.length > 0"
      class="mt-3 text-2xs text-content-muted"
    >
      {{ t('Enable one RTMP or RTMPS destination. Use Record separately to save an MP4.') }}
    </p>
    <div v-if="stage !== 'review'" class="mt-4 flex justify-end gap-2">
      <Button text severity="secondary" :label="t('Cancel')" @click="ui.closeDialog()" />
      <Button
        :label="
          stage === 'checking'
            ? t('Checking...')
            : t('Go Live ({count})', { count: enabled.length })
        "
        :disabled="!canStart || stage === 'checking'"
        @click="start"
      />
    </div>
  </Dialog>
</template>
