<script setup lang="ts">
import { Gamepad2, RefreshCw } from 'lucide-vue-next'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { onMounted, ref } from 'vue'
import SettingsRow from '@Renderer/Components/Settings/SettingsRow.vue'
import SettingsSection from '@Renderer/Components/Settings/SettingsSection.vue'
import { useXboxStore } from '@Renderer/Stores/XboxStore'

const xbox = useXboxStore()
const confirmDisconnect = ref(false)

onMounted(() => {
  if (xbox.linked) {
    void xbox.refresh()
  }
})

async function disconnect(): Promise<void> {
  confirmDisconnect.value = false
  await xbox.unlink()
}

function powerLabel(state: string): string {
  if (state === 'On') {
    return 'On'
  }
  if (state === 'ConnectedStandby') {
    return 'Standby'
  }
  return state === '' ? 'Unknown' : state
}
</script>

<template>
  <SettingsSection title="Xbox account">
    <p class="mb-3 text-2xs text-content-muted">
      Stream your Xbox into StreamStudio without a capture card. The console sends its picture and
      sound over your network, much like the Xbox app. This is not an official Microsoft feature, so
      it can stop working after an Xbox update.
    </p>
    <SettingsRow label="Account" tag="div">
      <div v-if="xbox.status === null" class="text-content-muted">Loading...</div>
      <div v-else-if="xbox.status.linked" class="flex items-center gap-2">
        <span class="flex-1 truncate">
          Signed in{{ xbox.status.gamertag === '' ? '' : ` as ${xbox.status.gamertag}` }}
        </span>
        <Button
          size="small"
          severity="danger"
          outlined
          label="Disconnect"
          @click="confirmDisconnect = true"
        />
      </div>
      <div v-else-if="xbox.status.pending" class="flex items-center gap-2">
        <span class="flex-1">
          Enter code
          <strong class="tracking-widest">{{ xbox.status.pending.userCode }}</strong>
          in the browser window that opened
        </span>
        <Button size="small" severity="secondary" label="Cancel" @click="xbox.cancel()" />
      </div>
      <div v-else class="flex items-center gap-2">
        <Button size="small" label="Sign in with Microsoft" @click="xbox.link()" />
        <span class="text-2xs text-status-live">{{ xbox.status.error }}</span>
      </div>
    </SettingsRow>
  </SettingsSection>

  <SettingsSection v-if="xbox.status?.linked" title="Your consoles">
    <div class="mb-2 flex items-center justify-between">
      <span class="text-2xs text-content-muted">
        Turn on Remote features in the console settings. Instant-on power mode and a wired
        connection work best.
      </span>
      <Button
        size="small"
        severity="secondary"
        :disabled="xbox.status.consolesLoading"
        @click="xbox.refresh()"
      >
        <RefreshCw :size="13" :class="xbox.status.consolesLoading ? 'animate-spin' : ''" />
        <span class="ml-1">Refresh</span>
      </Button>
    </div>
    <p v-if="xbox.status.error !== ''" class="mb-2 text-2xs text-status-live">
      {{ xbox.status.error }}
    </p>
    <div
      v-for="console in xbox.consoles"
      :key="console.id"
      class="mb-1.5 flex items-center gap-2.5 rounded-md bg-surface-raised px-3 py-2"
    >
      <Gamepad2 :size="16" class="shrink-0 text-content-muted" />
      <span class="flex-1 truncate font-medium">{{ console.name }}</span>
      <span class="text-2xs text-content-muted">{{ console.consoleType }}</span>
      <span class="rounded bg-surface-field px-1.5 py-0.5 text-2xs">
        {{ powerLabel(console.powerState) }}
      </span>
    </div>
    <p v-if="xbox.consoles.length === 0 && !xbox.status.consolesLoading" class="text-content-muted">
      No consoles found on this account. Make sure the console is signed in with it and has Remote
      features turned on.
    </p>
    <p class="mt-3 text-2xs text-content-muted">
      To use a console, choose Add Source and pick Xbox. The picture appears as a normal source you
      can move and resize.
    </p>
  </SettingsSection>

  <Dialog
    :visible="confirmDisconnect"
    modal
    header="Disconnect Xbox account?"
    :draggable="false"
    :style="{ width: '26rem', maxWidth: '94vw' }"
    @update:visible="confirmDisconnect = false"
  >
    <p class="mb-5 text-content-secondary">
      The saved sign-in is removed and any running Xbox stream stops. Xbox sources stay in your
      scenes but stay black until you sign in again.
    </p>
    <div class="flex justify-end gap-2">
      <Button text severity="secondary" label="Cancel" @click="confirmDisconnect = false" />
      <Button severity="danger" label="Disconnect" @click="disconnect" />
    </div>
  </Dialog>
</template>
