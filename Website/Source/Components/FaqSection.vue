<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'

interface Question {
  question: string
  answer: string
}

const questions: Question[] = [
  {
    question: 'Does it work on my computer?',
    answer:
      'StreamStudio runs on 64-bit Windows 10 and 11. A recent graphics card with a hardware video encoder helps, but the app also works with the processor encoder, and the automatic settings pick what suits your machine.'
  },
  {
    question: 'Do I need a capture card for my Xbox?',
    answer:
      'No. You sign in with your Microsoft account and add your Xbox as a source. Other consoles still need a capture card, and PlayStation is not supported yet.'
  },
  {
    question: 'Is the Xbox feature official?',
    answer:
      'No. It uses the same remote streaming service that Microsoft’s own apps use, but it is not an official Microsoft feature, so it can change or stop working after an Xbox update.'
  },
  {
    question: 'Why does Windows show a SmartScreen warning?',
    answer:
      'This early build is not yet code signed, so Windows treats it as an unknown program. Choose More information, then Run anyway. You can compare the SHA-256 checksum on this page with your download first. Later versions will be signed.'
  },
  {
    question: 'Which streaming platforms can I use?',
    answer:
      'Twitch and YouTube can be linked to your account, so StreamStudio sets the title and category for you. Kick and any other RTMP server work with a stream key.'
  },
  {
    question: 'Is it based on OBS?',
    answer:
      'It is built on libobs, the open-source engine behind OBS Studio, with its own interface on top. StreamStudio is an independent project and is not affiliated with the OBS Project.'
  },
  {
    question: 'What does it send about me?',
    answer:
      'No analytics and no ads. The app contacts your streaming platforms, Microsoft for Xbox, and our update and sign-in server. The privacy policy lists everything in detail.'
  }
]
</script>

<template>
  <section id="faq" class="mx-auto max-w-3xl scroll-mt-24 px-5 py-20 md:py-28">
    <h2 v-reveal class="text-center text-4xl font-bold tracking-tight md:text-5xl">
      Questions, answered
    </h2>
    <div class="mt-12 flex flex-col gap-3">
      <details
        v-for="(item, index) in questions"
        :key="item.question"
        v-reveal="index * 40"
        class="group rounded-2xl border border-white/10 bg-surface-base px-6 py-1 shadow-card open:border-brand/30"
      >
        <summary
          class="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-[16px] font-semibold marker:hidden [&::-webkit-details-marker]:hidden"
        >
          {{ item.question }}
          <ChevronDown
            :size="18"
            class="shrink-0 text-content-muted transition duration-300 group-open:rotate-180 group-open:text-brand"
          />
        </summary>
        <p class="pb-5 text-[15px] leading-relaxed text-content-secondary">{{ item.answer }}</p>
      </details>
    </div>
  </section>
</template>
