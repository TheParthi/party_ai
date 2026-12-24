// Browser tests: the built extension in a real Chromium, the real backend, and a scripted model provider.
//   npm run test:browser              all files
//   npm run test:browser -- panel     only files whose name contains "panel"; several names are possible
// QA_SLOT=1 (to 9) uses other ports, another database and another build, so that runs can go on side by side, also with those of the Windows app.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildExtension, newProfile, openBrowser, removeProfile } from './browser.mjs'
import { startSite } from './site.mjs'
import { startStack } from './stack.mjs'

const only = process.argv.length > 2 ? process.argv.slice(2) : ['']
const slot = Number(process.env.QA_SLOT ?? 0)
const files = readdirSync(new URL('tests/', import.meta.url)).filter((name) => only.some((part) => name.includes(part)))
const sounds = mkdtempSync(join(tmpdir(), 'quickassist-speech-'))
const speech = join(sounds, 'meeting.wav')
const script = fileURLToPath(new URL('../../../infrastructure/scripts/speak.ps1', import.meta.url))
const spoken = files.includes('7-meeting.mjs') && process.platform === 'win32' && spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, speech]).status === 0
const sitePort = slot ? 8402 + slot * 3 : 8297
const [stack, site] = await Promise.all([
  startStack({ website: `http://127.0.0.1:${sitePort}`, ...(slot && { port: 8400 + slot * 3, providerPort: 8401 + slot * 3, database: `quickassist_test_browser_${slot}` }) }),
  startSite(sitePort, spoken ? speech : undefined),
])
const builds = buildExtension(stack.origin, slot ? `dist-e2e-${slot}` : 'dist-e2e')
let [passed, failed] = [0, 0]

for (const file of files) {
  const { default: suite, sites = false, options } = await import(`./tests/${file}`)
  const extension = sites ? builds.onAllSites : builds.plain
  const profile = newProfile()
  let browser
  console.log(`\n${file}`)
  const start = async () => (browser = await openBrowser(extension, profile, options))
  const test = async (name, action) => {
    const began = Date.now()
    try {
      await action()
      passed += 1
      console.log(`  ok    ${name} (${Date.now() - began} ms)`)
    } catch (error) {
      failed += 1
      console.log(`  FAIL  ${name}\n${error.stack.replace(/^/gm, '        ')}`)
      error.reported = true
      if (!process.env.QA_ALL) throw error // later steps of the same file build on this one
    }
  }
  try {
    await start()
    await browser.page.goto(site.url)
    await suite({ test, stack, site, browser, restart: async (between) => {
      await browser.close()
      between?.(profile)
      return start()
    } })
  } catch (error) {
    if (!error.reported) {
      failed += 1
      console.log(`  FAIL  ${error.stack}`)
    }
  } finally {
    await browser?.close().catch(() => undefined)
    removeProfile(profile)
  }
}
stack.stop()
site.close()
rmSync(sounds, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
