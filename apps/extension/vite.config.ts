import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

/** Chrome reads woff2, so the older copies of the formula fonts would only make the extension larger. */
const onlyWoff2 = {
  name: 'only-woff2',
  enforce: 'pre' as const,
  transform: (code: string, id: string) =>
    id.includes('katex.min.css') ? code.replace(/,url\([^)]*\.(woff|ttf)\) format\("[a-z]+"\)/g, '') : undefined,
}

/** The pages and the service worker. scripts/build.mjs adds the content scripts and the manifest. */
export default defineConfig({
  plugins: [onlyWoff2, react(), tailwindcss()],
  resolve: { alias: { '@ui': path('../../packages/ui/src'), '@platform': path('./src/platform.ts'), '@': path('../../packages/assistant/src'), '~': path('./src') } },
  base: './',
  build: {
    outDir: 'dist',
    target: 'chrome120',
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: { panel: path('./panel.html'), popup: path('./popup.html'), microphone: path('./microphone.html'), background: path('./src/background/index.ts') },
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
