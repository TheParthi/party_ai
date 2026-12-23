import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

/** The pages and the service worker. scripts/build.mjs adds the content scripts and the manifest. */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@ui': path('../../packages/ui/src'), '@': path('./src') } },
  base: './',
  build: {
    outDir: 'dist',
    target: 'chrome120',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: { panel: path('./panel.html'), popup: path('./popup.html'), background: path('./src/background/index.ts') },
      output: { entryFileNames: '[name].js', chunkFileNames: 'assets/[name]-[hash].js', assetFileNames: 'assets/[name]-[hash][extname]' },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    maxWorkers: 2,
    testTimeout: 15_000,
    css: false,
  },
})
