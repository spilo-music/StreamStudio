import { resolve } from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  root: resolve(import.meta.dirname, 'Source/Renderer'),
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@Protocol': resolve(import.meta.dirname, '../Shared/Protocol/Generated'),
      '@Common': resolve(import.meta.dirname, 'Source/Common'),
      '@Renderer': resolve(import.meta.dirname, 'Source/Renderer')
    }
  },
  server: {
    fs: { allow: [resolve(import.meta.dirname, '..')] }
  },
  build: {
    outDir: resolve(import.meta.dirname, 'Dist/Renderer'),
    emptyOutDir: true,
    rollupOptions: { input: resolve(import.meta.dirname, 'Source/Renderer/Index.html') },
    target: 'safari18'
  }
})
