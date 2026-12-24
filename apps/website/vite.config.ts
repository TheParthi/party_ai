import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { searchEngines } from './search-engines.ts'

const backend = process.env.QA_BACKEND_URL ?? 'http://127.0.0.1:8200'
const port = Number(process.env.QA_WEBSITE_PORT ?? 5200)

/** The headline is the first thing on every page, so its font is asked for together with the script. */
const preloadFont = (): Plugin => ({
  name: 'preload-font',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      const file = Object.keys(bundle ?? {}).find((name) => name.includes('anek-latin-latin-wdth'))
      if (!file) return []
      const attrs = { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: true }
      return [{ tag: 'link', attrs, injectTo: 'head' }]
    },
  },
})

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFont(), searchEngines()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Everything is a file of its own: the content security policy allows no data: fonts.
  build: { outDir: process.env.QA_OUT_DIR ?? 'dist', assetsInlineLimit: 0 },
  // The website calls /api on its own origin, so the refresh cookie stays same-site.
  server: { port, strictPort: true, proxy: { '/api': backend } },
  preview: { port, strictPort: true, proxy: { '/api': backend } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    maxWorkers: 2,
    testTimeout: 15_000,
    css: false,
  },
})
