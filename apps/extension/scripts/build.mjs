// Builds dist/, which Chrome loads as an unpacked extension. With --watch it rebuilds on every change.
import { rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { manifest } from './manifest.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const watch = process.argv.includes('--watch') ? {} : null
const mode = watch ? 'development' : 'production'

const outDir = process.env.QA_OUT_DIR || 'dist'
if (!/^dist[\w-]*$/.test(outDir)) throw new Error('QA_OUT_DIR must be a folder name that starts with "dist"')

rmSync(`${root}/${outDir}`, { recursive: true, force: true })
await build({ root, mode, logLevel: 'warn', build: { outDir, watch, emptyOutDir: false, sourcemap: Boolean(watch) } })

/** Chrome refuses a content script with characters such as U+FFFF, which are allowed in JavaScript and stand in KaTeX. */
const plainLetters = {
  name: 'plain-letters',
  generateBundle(_options, bundle) {
    const escape = (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`
    for (const file of Object.values(bundle)) if (file.type === 'chunk') file.code = file.code.replace(/[^\0-\x7f]/g, escape)
  },
}

// Chrome injects these as classic scripts, so each one is a single file without imports.
for (const name of ['selection', 'answer', 'formulas', 'region']) {
  await build({
    root,
    mode,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [plainLetters],
    resolve: { alias: { '@': `${root}/../../packages/assistant/src`, '~': `${root}/src` } },
    build: {
      watch,
      emptyOutDir: false,
      outDir,
      target: 'chrome120',
      lib: { entry: `src/content/${name}.ts`, formats: ['iife'], name: `quickassist_${name}`, fileName: () => `content/${name}.js` },
    },
  })
}
writeFileSync(`${root}/${outDir}/manifest.json`, JSON.stringify(manifest, null, 2))
console.log(`Extension ${manifest.version} built in ${root}${outDir}`)
