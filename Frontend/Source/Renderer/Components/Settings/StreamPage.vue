<script setup lang="ts">
import { Plus, Trash2 } from 'lucide-vue-next'
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import DestinationBadge from '@Renderer/Components/Common/DestinationBadge.vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { StreamSettings } from '@Renderer/Models/SettingsModel'
import {
  createDestination,
  DestinationKinds,
  DestinationPresets
} from '@Renderer/Services/Destinations'

const model = defineModel<StreamSettings>({ required: true })

const protocols = [
  { label: 'RTMP / RTMPS', value: 'Rtmp' },
  { label: 'SRT', value: 'Srt' }
]

function add(kind: (typeof DestinationKinds)[number]): void {
  model.value.destinations.push(createDestination(kind, model.value.destinations))
}

function remove(index: number): void {
  model.value.destinations.splice(index, 1)
}
</script>

<template>
  <SettingsSection title="Destinations">
    <p class="mb-3 text-2xs text-content-muted">
      Go Live streams to every enabled destination at once, with one shared encode. Stream keys are
      kept in memory only.
    </p>
    <div
      v-for="(destination, index) in model.destinations"
      :key="destination.id"
      class="mb-2 rounded-md bg-surface-raised p-3"
    >
      <div class="mb-1 flex items-center gap-2.5">
        <DestinationBadge :kind="destination.kind" />
        <InputText
          v-model="destination.name"
          class="flex-1"
          size="small"
          autocomplete="off"
          :aria-label="`${destination.name} name`"
        />
        <ToggleSwitch v-model="destination.enabled" :aria-label="`${destination.name} enabled`" />
        <Button
          text
          size="small"
          severity="secondary"
          :aria-label="`Remove ${destination.name}`"
          @click="remove(index)"
        >
          <Trash2 :size="14" />
        </Button>
      </div>
      <SettingsRow v-if="destination.kind === 'custom'" label="Protocol">
        <Select
          v-model="destination.protocol"
          :options="protocols"
          option-label="label"
          option-value="value"
          fluid
        />
      </SettingsRow>
      <SettingsRow label="Server">
        <InputText v-model="destination.url" fluid autocomplete="off" />
      </SettingsRow>
      <SettingsRow label="Stream key" hint="Kept in memory only">
        <Password
          v-model="destination.key"
          class="w-full"
          input-class="w-full"
          fluid
          toggle-mask
          :feedback="false"
          autocomplete="off"
        />
      </SettingsRow>
    </div>
    <p v-if="model.destinations.length === 0" class="mb-2 text-content-muted">
      No destinations yet. Add one below.
    </p>
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="kind in DestinationKinds"
        :key="kind"
        size="small"
        severity="secondary"
        @click="add(kind)"
      >
        <Plus :size="14" />
        <span class="ml-1">{{ DestinationPresets[kind].label }}</span>
      </Button>
    </div>
  </SettingsSection>
  <SettingsSection title="Encoding">
    <SettingsRow label="Video bitrate" hint="Kbps, shared by all destinations">
      <InputNumber
        v-model="model.bitrateKbps"
        fluid
        :min="100"
        :max="100000"
        :step="100"
        :use-grouping="false"
      />
    </SettingsRow>
  </SettingsSection>
</template>
