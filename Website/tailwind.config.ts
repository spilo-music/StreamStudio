import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./index.html', './privacy.html', './Source/**/*.{vue,ts}'],
  theme: {
    extend: {
      colors: {
        surface: {
          window: '#0a0b0c',
          base: '#141517',
          raised: '#1b1d20',
          field: '#222427',
          hover: '#2b2e32'
        },
        content: {
          primary: '#f2f3f5',
          secondary: '#c4c7cc',
          muted: '#7d838c'
        },
        brand: {
          DEFAULT: '#53fc18',
          light: '#7dff4f',
          dark: '#3bc40f'
        },
        status: {
          warning: '#f5b84a',
          danger: '#e5334f'
        }
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(83,252,24,0.18), 0 30px 120px -20px rgba(83,252,24,0.28)',
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 20px 60px -30px rgba(0,0,0,0.9)'
      },
      backgroundImage: {
        grid: 'linear-gradient(to right, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.045) 1px, transparent 1px)'
      },
      keyframes: {
        drift: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' }
        },
        pulseDot: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.35' }
        }
      },
      animation: {
        drift: 'drift 7s ease-in-out infinite',
        'pulse-dot': 'pulseDot 1.6s ease-in-out infinite'
      }
    }
  },
  plugins: []
}

export default config
