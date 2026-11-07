import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: 'class',
  content: ['./Source/Renderer/**/*.{vue,ts,html}'],
  theme: {
    extend: {
      colors: {
        surface: {
          window: '#0a0b0c',
          base: '#141517',
          preview: '#050606',
          raised: '#1b1d20',
          field: '#222427',
          hover: '#2b2e32'
        },
        content: {
          primary: '#f2f3f5',
          secondary: '#c4c7cc',
          muted: '#7d838c'
        },
        primary: {
          DEFAULT: '#53fc18',
          light: '#7dff4f',
          dark: '#3bc40f'
        },
        status: {
          success: '#53fc18',
          warning: '#f5b84a',
          danger: '#e5334f',
          live: '#ff4d6d'
        }
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['Inter Variable', 'Inter', 'system-ui', 'sans-serif']
      },
      fontSize: {
        '2xs': ['0.6875rem', '1rem']
      },
      keyframes: {
        pulseLive: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.35' }
        }
      },
      animation: {
        live: 'pulseLive 1.4s ease-in-out infinite'
      }
    }
  },
  plugins: []
}

export default config
