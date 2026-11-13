<script setup lang="ts">
import goLiveScreen from '@Site/Assets/Screens/go-live.webp'
import type { FeatureRow } from '@Site/Types/Content'

const rows: FeatureRow[] = [
  {
    name: 'One shared encode',
    text: 'Your PC encodes the picture once, however many destinations you add.'
  },
  {
    name: 'A status for each destination',
    text: 'Every platform shows if it is live, reconnecting or failed, and one failing platform never stops the rest.'
  },
  {
    name: 'Keys stay in memory',
    text: 'Stream keys are never written to disk.'
  }
]
</script>

<template>
  <section id="multistream" class="section" aria-labelledby="multistream-h">
    <div class="wrap">
      <div class="section-head">
        <h2 id="multistream-h">Go live on every platform at once.</h2>
        <p>
          Add Twitch, YouTube, Kick or a custom RTMP, RTMPS or SRT server. Each destination has its
          own title and fields.
        </p>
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
            :src="goLiveScreen"
            alt="The Go Live dialog with a title, category and stream key for Twitch and a title, description and visibility for YouTube"
            loading="lazy"
          />
        </div>
      </div>
    </div>
  </section>
</template>
