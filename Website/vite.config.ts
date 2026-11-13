import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@Site': resolve(import.meta.dirname, 'Source')
    }
  },
  build: {
    outDir: 'Dist',
    emptyOutDir: true,
    target: 'es2022',
    ssrEmitAssets: true
  }
})
