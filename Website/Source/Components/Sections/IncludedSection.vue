<script setup lang="ts">
import generalScreen from '@Site/Assets/Screens/settings-general.webp'
import type { FeatureRow } from '@Site/Types/Content'

const rows: FeatureRow[] = [
  {
    name: 'The OBS engine',
    text: 'The OBS Studio 33 runtime ships inside, so there is no separate OBS to install.'
  },
  {
    name: '13 languages',
    text: 'English and twelve more, from Magyar to 日本語, switched in the settings.'
  },
  {
    name: 'Xbox as a source',
    text: 'Add your console from your Microsoft account, no capture card needed.'
  },
  {
    name: 'Signed updates',
    text: 'Updates download only the parts that changed and are checked against a signature.'
  },
  {
    name: 'Encrypted scenes',
    text: 'Your scenes are encrypted for your Windows account.'
  }
]
</script>

<template>
  <section
    id="included"
    class="section ground-inverse"
    data-moment="line-carries-colour"
    data-moment-opts='{"from": "base"}'
    aria-labelledby="included-h"
  >
    <div class="wrap">
      <div class="section-head">
        <h2 id="included-h">Everything is in one installer.</h2>
      </div>
      <div class="grid grid--top fill">
        <ul class="rows span-6">
          <li v-for="row in rows" :key="row.name">
            <span class="rows__name">{{ row.name }}</span>
            <p>{{ row.text }}</p>
          </li>
        </ul>
        <div class="frame frame--photo frame--fill span-6 start-7">
          <img
            class="frame__img"
            :src="generalScreen"
            alt="The general settings of StreamStudio with the language, the automatic settings and the updates"
            loading="lazy"
          />
        </div>
      </div>
    </div>
  </section>
</template>
