<script setup lang="ts">
import accountsScreen from '@Site/Assets/Screens/settings-stream.webp'
import PlatformIcon from '@Site/Components/Common/PlatformIcon.vue'
import { AccountRows } from '@Site/Content/Platforms'
</script>

<template>
  <section id="accounts" class="section" aria-labelledby="accounts-h">
    <div class="wrap">
      <div class="section-head">
        <h2 id="accounts-h">Connect accounts, skip the stream keys.</h2>
        <p>
          Connected Twitch and YouTube accounts fetch the key and push your title when you go live.
        </p>
      </div>
      <div class="grid grid--top fill">
        <ul class="rows span-6">
          <li v-for="row in AccountRows" :key="row.name" class="account-row">
            <PlatformIcon v-if="row.kind !== null" :kind="row.kind" />
            <div>
              <span class="rows__name">{{ row.name }}</span>
              <p>{{ row.text }}</p>
            </div>
          </li>
        </ul>
        <div class="frame frame--photo frame--fill span-6 start-7">
          <img
            class="frame__img"
            :src="accountsScreen"
            alt="The stream settings with Twitch, YouTube and Kick destinations, each with a Connect button, a server and a stream key field"
            loading="lazy"
          />
        </div>
      </div>
    </div>
  </section>
</template>
