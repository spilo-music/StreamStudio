import '@fontsource-variable/inter'
import { createApp } from 'vue'
import './Styles/Tailwind.css'
import App from './App.vue'
import { vReveal } from './Directives/Reveal'

createApp(App).directive('reveal', vReveal).mount('#app')
