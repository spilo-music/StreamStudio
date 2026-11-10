<script setup lang="ts">
import { site } from '@Site/Config/SiteConfig'
import SiteFooter from './Components/SiteFooter.vue'
import SiteHeader from './Components/SiteHeader.vue'

interface Section {
  title: string
  paragraphs: string[]
  items?: string[]
}

const sections: Section[] = [
  {
    title: 'The short version',
    paragraphs: [
      'StreamStudio keeps your settings and accounts on your own computer. It has no analytics, no tracking and no ads, and we do not sell or share personal data.',
      'The app talks to the services you choose to use (Twitch, YouTube, Kick, Xbox) and to our own server for updates and for the YouTube sign-in. This page lists exactly what is stored and what is sent.'
    ]
  },
  {
    title: 'What is stored on your computer',
    paragraphs: ['All of this stays on your computer. We cannot see it.'],
    items: [
      'Your settings, scenes and sources, in your Windows user profile.',
      'The sign-in tokens of the accounts you link (Twitch, YouTube, Xbox). They are stored encrypted with Windows protection and are never given to the app window.',
      'Stream keys you type in. They are kept in memory only and are gone when you close the app.',
      'A log of the background engine, used to find problems. It stays on your computer.'
    ]
  },
  {
    title: 'What the app sends, and to whom',
    paragraphs: [
      'The app contacts only the services below, and only when the matching feature is used.'
    ],
    items: [
      'Twitch, YouTube and Kick: when you sign in and when you go live, so the title, category and stream key can be set. Their own privacy policies apply to that data.',
      'Microsoft: when you sign in for Xbox and when the Xbox picture and sound are streamed to you.',
      'Our update server (updates.strmstudio.hu): to check for and download updates. Like any web server it records your IP address, the time and the file requested in an access log. Those logs are deleted automatically after about two weeks and are used only to keep the service secure and running.',
      'Our sign-in server, which is the same address: to link a YouTube account, the short sign-in code and later the refresh token pass through it on their way to Google. It adds a secret that must not be inside the app and forwards the request. It does not store codes or tokens, and the contents of requests are never written to a log.',
      'Cloudflare: only if you run the automatic settings, which send a few seconds of dummy data to Cloudflare’s public speed test to measure your upload speed.',
      'Twitch image servers: to show the box art of categories when you pick one.'
    ]
  },
  {
    title: 'Google user data',
    paragraphs: [
      'When you link a YouTube account, StreamStudio asks for permission to manage your YouTube account (the youtube scope). It uses this only to create your live broadcast and stream, set its title, description and privacy, and read your channel name. This data is not used for advertising, is not sold or shared with anyone, and is not read by people.',
      'StreamStudio’s use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.',
      'You can disconnect the account in the app at any time, and you can remove the permission in your Google account under Security, Third-party access.'
    ]
  },
  {
    title: 'Problem reports',
    paragraphs: [
      'Settings, Advanced has a button that copies a problem report to your clipboard. It lists app and computer details and the latest engine log, with your user name, long tokens and stream addresses hidden. It is never sent anywhere. You decide whether to paste it into a message to us.'
    ]
  },
  {
    title: 'Your choices',
    paragraphs: [],
    items: [
      'Disconnect any linked account in Settings to delete its stored sign-in.',
      'Turn automatic update checks off in Settings, General.',
      'Uninstall StreamStudio from Windows. The uninstaller can also delete your settings, scenes and accounts.'
    ]
  },
  {
    title: 'Children',
    paragraphs: [
      'StreamStudio is not directed at children under 13 and does not knowingly collect their data.'
    ]
  },
  {
    title: 'Changes to this policy',
    paragraphs: [
      'If this policy changes, the new version appears on this page with a new date. Last updated: ' +
        site.updatedOn +
        '.'
    ]
  }
]
</script>

<template>
  <SiteHeader />
  <main class="relative">
    <div
      class="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(60%_80%_at_50%_0%,rgba(83,252,24,0.14),transparent_70%)]"
      aria-hidden="true"
    />
    <article class="relative mx-auto max-w-3xl px-5 pb-24 pt-36">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand">Privacy policy</p>
      <h1 class="mt-4 text-balance text-4xl font-bold tracking-tight md:text-5xl">
        What StreamStudio stores, sends and never collects
      </h1>
      <p class="mt-5 text-sm text-content-muted">Last updated: {{ site.updatedOn }}</p>
      <section v-for="section in sections" :key="section.title" class="mt-12">
        <h2 class="text-2xl font-semibold tracking-tight">{{ section.title }}</h2>
        <p
          v-for="paragraph in section.paragraphs"
          :key="paragraph"
          class="mt-4 text-[16px] leading-relaxed text-content-secondary"
        >
          {{ paragraph }}
        </p>
        <ul v-if="section.items" class="mt-4 flex flex-col gap-3">
          <li
            v-for="item in section.items"
            :key="item"
            class="flex gap-3 text-[16px] leading-relaxed text-content-secondary"
          >
            <span class="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span>{{ item }}</span>
          </li>
        </ul>
      </section>
      <section class="mt-12">
        <h2 class="text-2xl font-semibold tracking-tight">Contact</h2>
        <p v-if="site.contactEmail !== ''" class="mt-4 text-[16px] text-content-secondary">
          Questions about this policy can be sent to
          <a :href="`mailto:${site.contactEmail}`" class="text-brand hover:underline">{{
            site.contactEmail
          }}</a
          >.
        </p>
        <p v-else class="mt-4 text-[16px] text-content-secondary">
          Contact details are published together with the public release.
        </p>
      </section>
    </article>
  </main>
  <SiteFooter />
</template>
