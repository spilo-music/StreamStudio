import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve(import.meta.dirname, 'Source/Renderer'),
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@Common': resolve(import.meta.dirname, 'Source/Common'),
      '@Renderer': resolve(import.meta.dirname, 'Source/Renderer')
    }
  },
  build: {
    outDir: resolve(import.meta.dirname, 'Dist/Renderer'),
    emptyOutDir: true,
    target: 'chrome140'
  }
})
