import { definePreset } from '@primeuix/themes'
import Aura from '@primeuix/themes/aura'

export const StudioPreset = definePreset(Aura, {
  components: {
    slider: {
      track: { background: '#2b2e32', size: '8px', borderRadius: '4px' },
      range: { background: '{primary.400}' },
      handle: {
        width: '16px',
        height: '16px',
        borderRadius: '50%',
        background: '#ffffff',
        hoverBackground: '#ffffff',
        content: {
          width: '16px',
          height: '16px',
          borderRadius: '50%',
          background: '#ffffff',
          hoverBackground: '#ffffff',
          shadow: '0 1px 6px rgba(0, 0, 0, 0.55)'
        }
      }
    }
  },
  semantic: {
    borderRadius: { none: '0', xs: '6px', sm: '6px', md: '6px', lg: '6px', xl: '6px' },
    primary: {
      50: '#f1ffe9',
      100: '#dcffc7',
      200: '#bcff94',
      300: '#8dff55',
      400: '#53fc18',
      500: '#53fc18',
      600: '#3bc40f',
      700: '#2e9a0d',
      800: '#277a10',
      900: '#226613',
      950: '#0d3a05'
    },
    colorScheme: {
      dark: {
        surface: {
          0: '#ffffff',
          50: '#f2f3f5',
          100: '#c4c7cc',
          200: '#9aa0a8',
          300: '#7d838c',
          400: '#5c626a',
          500: '#464b52',
          600: '#34383d',
          700: '#2b2e32',
          800: '#1b1d20',
          900: '#141517',
          950: '#0a0b0c'
        },
        primary: {
          color: '{primary.400}',
          contrastColor: '#000000',
          hoverColor: '{primary.300}',
          activeColor: '{primary.200}'
        },
        highlight: {
          background: 'color-mix(in srgb, {primary.400}, transparent 88%)',
          focusBackground: 'color-mix(in srgb, {primary.400}, transparent 80%)',
          color: '{primary.400}',
          focusColor: '{primary.300}'
        },
        content: {
          borderColor: 'transparent'
        },
        formField: {
          background: '#222427',
          disabledBackground: '#1b1d20',
          filledBackground: '#222427',
          filledHoverBackground: '#2b2e32',
          filledFocusBackground: '#222427',
          borderColor: 'transparent',
          hoverBorderColor: 'transparent',
          focusBorderColor: '{primary.400}'
        },
        overlay: {
          select: { background: '#1b1d20', borderColor: 'transparent' },
          popover: { background: '#1b1d20', borderColor: 'transparent' },
          modal: { background: '#141517', borderColor: 'transparent' }
        }
      }
    }
  }
})
