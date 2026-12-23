import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const backend = process.env.QA_BACKEND_URL ?? 'http://127.0.0.1:8200'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@/components/ui': fileURLToPath(new URL('../../packages/ui/src', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // The panel calls /api on its own origin, so the refresh cookie stays same-site.
  server: { port: 5180, strictPort: true, proxy: { '/api': backend } },
  preview: { port: 5180, strictPort: true, proxy: { '/api': backend } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    maxWorkers: 2,
    // Files share one jsdom per worker, which halves the run. src/test/setup.ts resets the shared state.
    isolate: false,
    testTimeout: 15_000,
    css: false,
  },
})
