import type { Config } from 'tailwindcss'

export default {
  prefix: 'tw-',
  content: ['./index.html', './Source/**/*.{vue,ts}'],
  corePlugins: {
    preflight: false
  },
  theme: {
    extend: {}
  },
  plugins: []
} satisfies Config
