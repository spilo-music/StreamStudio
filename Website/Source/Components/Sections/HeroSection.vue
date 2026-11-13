<script setup lang="ts">
import goLiveScreen from '@Site/Assets/Screens/go-live.webp'
import accountsScreen from '@Site/Assets/Screens/settings-stream.webp'
import studioScreen from '@Site/Assets/Screens/studio.webp'
import { Brand } from '@Site/Content/Brand'
</script>

<template>
  <section class="hero hero--triptych" data-enter aria-labelledby="hero-h">
    <div class="wrap">
      <div class="hero-text grid hero__grid">
        <div class="span-3">
          <h1 id="hero-h">Multistream studio for Windows</h1>
          <p class="hero__lead">
            Go live on up to eight destinations at once with one encode. The OBS engine is built in,
            so nothing else needs installing.
          </p>
        </div>
        <div
          class="ly-collage span-6 start-4"
          role="img"
          aria-label="The StreamStudio window with its scenes, sources and mixer, the Go Live dialog for Twitch and YouTube, and the stream settings"
        >
          <div class="ly-collage__set is-on">
            <div class="ly-piece" style="left: 4%; top: 6%; width: 92%; height: 52%">
              <img :src="studioScreen" alt="" style="object-position: 50% 50%" />
            </div>
            <div class="ly-piece" style="left: 34%; top: 50%; width: 62%; height: 46%">
              <img :src="goLiveScreen" alt="" style="object-position: 50% 30%" />
            </div>
          </div>
          <div class="ly-collage__set" aria-hidden="true">
            <div class="ly-piece" style="left: 4%; top: 6%; width: 58%; height: 90%">
              <img :src="goLiveScreen" alt="" style="object-position: 50% 20%" />
            </div>
            <div class="ly-piece" style="left: 44%; top: 40%; width: 52%; height: 56%">
              <img :src="studioScreen" alt="" style="object-position: 80% 60%" />
            </div>
          </div>
          <div class="ly-collage__set" aria-hidden="true">
            <div class="ly-piece" style="left: 4%; top: 6%; width: 62%; height: 70%">
              <img :src="accountsScreen" alt="" style="object-position: 50% 25%" />
            </div>
            <div class="ly-piece" style="left: 38%; top: 54%; width: 58%; height: 42%">
              <img :src="studioScreen" alt="" style="object-position: 90% 40%" />
            </div>
          </div>
        </div>
        <div class="span-3 start-10 hero__cta">
          <a class="btn btn--primary" :href="Brand.downloadTarget">{{ Brand.mainAction }}</a>
        </div>
      </div>
    </div>
  </section>
</template>
