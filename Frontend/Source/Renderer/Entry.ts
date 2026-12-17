import '@fontsource-variable/inter'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { createApp, watch } from 'vue'
import App from './Views/CaptureView.vue'
import { MotionService } from './Services/MotionService'
import { setLocale, t } from './Services/I18n'
import { MotionKey } from './Services/UseMotion'
import { useSettingsStore } from './Stores/SettingsStore'
import { StudioPreset } from './Theme/StudioPreset'
import './Styles/Main.css'

const pinia = createPinia()

const motion = new MotionService(
  () => useSettingsStore(pinia).current.general.animations,
  document.documentElement
)

const app = createApp(App)
  .use(pinia)
  .use(PrimeVue, { theme: { preset: StudioPreset, options: { darkModeSelector: '.dark' } } })
  .provide(MotionKey, motion)

watch(
  () => useSettingsStore(pinia).current.general.language,
  (language) => {
    setLocale(language)
    const locale = app.config.globalProperties.$primevue.config.locale
    if (locale !== undefined) {
      locale.aria = { ...locale.aria, close: t('Close') }
    }
  },
  { immediate: true }
)

app.mount('#app')
