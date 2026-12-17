<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Password from 'primevue/password'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { ref } from 'vue'
import DestinationBadge from '@Renderer/Components/Common/DestinationBadge.vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import type { DestinationConfig, StreamSettings } from '@Renderer/Models/SettingsModel'
import { providerOf, useAccountsStore } from '@Renderer/Stores/AccountsStore'
import {
  createDestination,
  DestinationKinds,
  DestinationPresets
} from '@Renderer/Services/Destinations'
import { t } from '@Renderer/Services/I18n'

const model = defineModel<StreamSettings>({ required: true })
const accounts = useAccountsStore()
const disconnecting = ref<DestinationConfig | null>(null)

async function confirmDisconnect(): Promise<void> {
  const target = disconnecting.value
  disconnecting.value = null
  if (target !== null) {
    await accounts.unlink(target.kind)
  }
}

const protocols = [{ label: t('RTMP / RTMPS'), value: 'Rtmp' }]

function add(kind: (typeof DestinationKinds)[number]): void {
  model.value.destinations.push(createDestination(kind, model.value.destinations))
}

function remove(index: number): void {
  model.value.destinations.splice(index, 1)
}
</script>

<template>
  <SettingsSection :title="t('Destinations')">
    <p class="mb-3 text-2xs text-content-muted">
      {{ t('Enable one RTMP or RTMPS destination. Stream keys stay in memory.') }}
    </p>
    <div
      v-for="(destination, index) in model.destinations"
      :key="destination.id"
      class="mb-2 rounded-md bg-surface-raised p-3"
    >
      <div class="mb-1 flex items-center gap-2.5">
        <DestinationBadge :kind="destination.kind" />
        <span class="flex-1 truncate font-medium">{{ destination.name }}</span>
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
      <SettingsRow v-if="providerOf(destination.kind) !== null" :label="t('Account')" tag="div">
        <div
          v-if="accounts.statusOf(destination.kind)?.configured !== true"
          class="flex items-center gap-2 text-content-muted"
        >
          <span class="flex-1">{{
            t('Not configured. Add your client IDs to oauth.local.json.')
          }}</span>
          <Button
            size="small"
            severity="secondary"
            :label="t('Open config file')"
            @click="accounts.openConfig()"
          />
        </div>
        <div v-else-if="accounts.isLinked(destination.kind)" class="flex items-center gap-2">
          <span class="flex-1 truncate">{{
            t('Connected as {name}', {
              name: accounts.statusOf(destination.kind)?.displayName ?? ''
            })
          }}</span>
          <Button
            size="small"
            severity="danger"
            outlined
            :label="t('Disconnect')"
            @click="disconnecting = destination"
          />
        </div>
        <div
          v-else-if="accounts.statusOf(destination.kind)?.pending"
          class="flex items-center gap-2"
        >
          <span class="flex-1">
            <template v-if="accounts.statusOf(destination.kind)?.pending?.userCode">
              {{ t('Enter code') }}
              <strong class="tracking-widest">{{
                accounts.statusOf(destination.kind)?.pending?.userCode
              }}</strong>
              {{ t('in the browser window that opened') }}
            </template>
            <template v-else>{{ t('Finish signing in in the window that opened') }}</template>
          </span>
          <Button
            size="small"
            severity="secondary"
            :label="t('Cancel')"
            @click="accounts.cancel(destination.kind)"
          />
        </div>
        <div v-else class="flex items-center gap-2">
          <Button size="small" :label="t('Connect')" @click="accounts.link(destination.kind)" />
          <span class="text-2xs text-status-live">{{
            accounts.statusOf(destination.kind)?.error
          }}</span>
        </div>
      </SettingsRow>
      <SettingsRow v-if="destination.kind === 'custom'" :label="t('Protocol')">
        <Select
          v-model="destination.protocol"
          :options="protocols"
          option-label="label"
          option-value="value"
          fluid
        />
      </SettingsRow>
      <SettingsRow v-if="!accounts.isLinked(destination.kind)" :label="t('Server')">
        <InputText v-model="destination.url" :aria-label="t('Server')" fluid autocomplete="off" />
      </SettingsRow>
      <SettingsRow
        v-if="!accounts.isLinked(destination.kind)"
        :label="t('Stream key')"
        :hint="t('Kept in memory only')"
      >
        <Password
          v-model="destination.key"
          :input-props="{ 'aria-label': t('Stream key') }"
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
      {{ t('No destinations yet. Add one below.') }}
    </p>
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="kind in DestinationKinds"
        :key="kind"
        size="small"
        severity="secondary"
        @click="add(kind)"
      >
        <DestinationBadge :kind="kind" :size="18" />
        <span class="ml-1">{{ t(DestinationPresets[kind].label) }}</span>
      </Button>
    </div>
  </SettingsSection>
  <SettingsSection :title="t('Encoding')">
    <SettingsRow
      :label="t('Video bitrate')"
      :hint="t('Kbps · maximum when adaptive bitrate is enabled')"
    >
      <InputNumber
        v-model="model.bitrateKbps"
        fluid
        :min="500"
        :max="50000"
        :step="100"
        :use-grouping="false"
      />
    </SettingsRow>
    <SettingsRow
      label="Adaptive bitrate"
      hint="Reduce video bitrate during network congestion and restore it gradually."
      ><ToggleSwitch v-model="model.dynamicBitrate" aria-label="Adaptive bitrate"
    /></SettingsRow>
  </SettingsSection>
  <Dialog
    :visible="disconnecting !== null"
    modal
    :header="t('Disconnect account?')"
    :draggable="false"
    :style="{ width: '26rem', maxWidth: '94vw' }"
    @update:visible="disconnecting = null"
  >
    <p class="mb-5 text-content-secondary">
      {{
        t(
          'Disconnect {name}? The saved sign-in is removed, and you will need to connect again before you can stream there without a stream key.',
          { name: disconnecting?.name ?? '' }
        )
      }}
    </p>
    <div class="flex justify-end gap-2">
      <Button text severity="secondary" :label="t('Cancel')" @click="disconnecting = null" />
      <Button severity="danger" :label="t('Disconnect')" @click="confirmDisconnect" />
    </div>
  </Dialog>
</template>
