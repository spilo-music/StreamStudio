import type { FaqEntry } from '@Site/Types/Content'

export const FaqEntries: FaqEntry[] = [
  {
    question: 'Do I need OBS Studio installed?',
    answer: 'No. The OBS engine is part of the StreamStudio installer.'
  },
  {
    question: 'Which Windows versions work?',
    answer: 'Windows 10 and 11, 64-bit. There is no Mac or Linux version.'
  },
  {
    question: 'Where are my stream keys stored?',
    answer:
      'In memory only, never on disk. Connected Twitch and YouTube accounts fetch the key when you go live.'
  },
  {
    question: 'How many platforms can I stream to?',
    answer: 'Up to eight destinations at once, all sharing one encode.'
  },
  {
    question: 'How do updates work?',
    answer:
      'The app checks every six hours and downloads only the parts that changed. You choose Update or Later.'
  }
]
