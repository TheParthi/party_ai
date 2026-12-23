import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

/** WebView2 reads woff2, so the older copies of the formula fonts would only make the program larger. */
const onlyWoff2 = {
  name: 'only-woff2',
  enforce: 'pre' as const,
  transform: (code: string, id: string) =>
    id.includes('katex.min.css') ? code.replace(/,url\([^)]*\.(woff|ttf)\) format\("[a-z]+"\)/g, '') : undefined,
}

export default defineConfig({
  plugins: [onlyWoff2, react(), tailwindcss()],
  resolve: { alias: { '@ui': path('../../packages/ui/src'), '@platform': path('./src/platform.ts'), '@': path('../../packages/assistant/src'), '~': path('./src') } },
  base: './',
  server: { port: 5190, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'chrome120', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 700 },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['src-tauri/**', 'node_modules/**', 'e2e/**'],
    maxWorkers: 2,
    testTimeout: 15_000,
    css: false,
  },
})
