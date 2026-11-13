<script setup lang="ts">
import studioScreen from '@Site/Assets/Screens/studio.webp'
</script>

<template>
  <section id="studio" class="section" aria-labelledby="studio-h">
    <div class="wrap">
      <div class="grid">
        <div class="span-5">
          <h2 id="studio-h">Scenes, sources and a mixer in one window.</h2>
        </div>
        <div class="span-6 start-7 stack-4">
          <p class="muted">
            Switch scenes with a click, rename them from the right-click menu, drag sources in the
            preview and keep a separate volume for every scene.
          </p>
          <a class="link" href="#accounts">See how accounts connect</a>
        </div>
      </div>
      <div class="frame frame--photo fill tw-mt-12">
        <img
          class="frame__img"
          :src="studioScreen"
          alt="StreamStudio with the preview, the scene and source lists and the audio mixer"
          loading="lazy"
        />
      </div>
    </div>
  </section>
</template>
