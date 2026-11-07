import '@fontsource-variable/inter'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { createApp, markRaw } from 'vue'
import App from './App.vue'
import { MotionService } from './Services/MotionService'
import { ServiceContainer } from './Services/ServiceContainer'
import { MotionKey } from './Services/UseMotion'
import { useSettingsStore } from './Stores/SettingsStore'
import { StudioPreset } from './Theme/StudioPreset'
import './Styles/Main.css'

const services = ServiceContainer.create(window.desktop)
const pinia = createPinia()
pinia.use(() => ({ services: markRaw(services) }))

const motion = new MotionService(
  () => useSettingsStore(pinia).current.general.animations,
  document.documentElement
)

createApp(App)
  .use(pinia)
  .use(PrimeVue, { theme: { preset: StudioPreset, options: { darkModeSelector: '.dark' } } })
  .provide(MotionKey, motion)
  .mount('#app')
