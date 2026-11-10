<script setup lang="ts">
import { Gamepad2, Radio, SlidersVertical, Sparkles } from 'lucide-vue-next'
import DownloadSection from './Components/DownloadSection.vue'
import FaqSection from './Components/FaqSection.vue'
import FeatureGrid from './Components/FeatureGrid.vue'
import HealthBand from './Components/HealthBand.vue'
import HeroSection from './Components/HeroSection.vue'
import PlatformStrip from './Components/PlatformStrip.vue'
import ScreenshotFrame from './Components/ScreenshotFrame.vue'
import SecuritySection from './Components/SecuritySection.vue'
import ShowcaseRow from './Components/ShowcaseRow.vue'
import SiteFooter from './Components/SiteFooter.vue'
import SiteHeader from './Components/SiteHeader.vue'
</script>

<template>
  <SiteHeader />
  <main>
    <HeroSection />
    <PlatformStrip />

    <ShowcaseRow
      eyebrow="Multistreaming"
      :icon="Radio"
      title="One click, every platform"
      text="Link your Twitch and YouTube accounts once. Go Live starts them together with a single shared encode, so your computer does the work only once."
      :bullets="[
        'Sign in with a short code, no passwords typed into the app',
        'Set the title and category once, with Twitch box art in the picker',
        'Add Kick or any RTMP server with a stream key',
        'Each destination shows its own status while you are live'
      ]"
    >
      <ScreenshotFrame
        src="/screens/settings.webp"
        alt="The StreamStudio settings window listing Twitch and YouTube destinations with Connect buttons"
        :width="1856"
        :height="1304"
        glow
      />
    </ShowcaseRow>

    <ShowcaseRow
      id="voice"
      eyebrow="Voice filters"
      :icon="Sparkles"
      title="A voice that sounds like a studio"
      text="Turn on the recommended voice and your microphone is cleaned up, levelled and protected from clipping. Fine-tune every step if you like."
      :bullets="[
        'Noise suppression that removes keyboard, fan and room noise',
        'A noise gate that mutes the microphone when you pause',
        'A compressor that evens out loud and quiet speech',
        'A limiter that stops sudden peaks, saved with your scenes'
      ]"
      reverse
    >
      <div class="mx-auto max-w-md">
        <ScreenshotFrame
          src="/screens/voice-filters.webp"
          alt="The Voice filters window with noise suppression, noise gate, compressor and limiter switched on"
          :width="1088"
          :height="1334"
          glow
        />
      </div>
    </ShowcaseRow>

    <ShowcaseRow
      eyebrow="Scenes and mixer"
      :icon="SlidersVertical"
      title="Switch scenes with style"
      text="Fade, slide or swipe between scenes. Every sound has its own level meter, delay for lip sync and a headphone button to listen in."
      :bullets="[
        'Cut, fade, slide and swipe, with the length you choose',
        'Scenes can be sources of other scenes',
        'Per-channel volume, mute, monitoring and delay',
        'Hotkeys for the microphone and for switching scenes'
      ]"
    >
      <div class="flex flex-col gap-5">
        <ScreenshotFrame
          src="/screens/scenes.webp"
          alt="The scene list with a Fade transition selector and the sources list"
          :width="1382"
          :height="544"
        />
        <ScreenshotFrame
          src="/screens/mixer.webp"
          alt="The audio mixer with level meters, delay fields and voice filter buttons"
          :width="1782"
          :height="544"
        />
      </div>
    </ShowcaseRow>

    <HealthBand />

    <ShowcaseRow
      id="xbox"
      eyebrow="Xbox"
      :icon="Gamepad2"
      title="Your Xbox, no capture card"
      text="Sign in with your Microsoft account, pick your console and add it like any other source. The picture and sound arrive over your network."
      :bullets="[
        'The Xbox shows up as a source you can move and resize',
        'Its sound has its own strip in the audio mixer',
        'A built-in sharpening pass for a crisper picture',
        'Choose 720p or 1080p to match your connection'
      ]"
      note="This uses the same remote streaming service as Microsoft's own apps. It is not an official Microsoft feature and can change after an Xbox update. Other consoles still need a capture card."
      reverse
    >
      <div class="mx-auto max-w-md">
        <ScreenshotFrame
          src="/screens/add-source.webp"
          alt="The Add Source window listing display capture, window capture, Xbox console, scene and other source types"
          :width="1024"
          :height="1000"
          glow
        />
      </div>
    </ShowcaseRow>

    <FeatureGrid />
    <SecuritySection />
    <FaqSection />
    <DownloadSection />
  </main>
  <SiteFooter />
</template>
