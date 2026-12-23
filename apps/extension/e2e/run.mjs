// Browser tests: the built extension in a real Chromium, the real backend, and a scripted model provider.
//   npm run test:browser              all files
//   npm run test:browser -- panel     only files whose name contains "panel"
import { readdirSync } from 'node:fs'
import { buildExtension, newProfile, openBrowser, removeProfile } from './browser.mjs'
import { startSite } from './site.mjs'
import { startStack } from './stack.mjs'

const only = process.argv[2] ?? ''
const files = readdirSync(new URL('tests/', import.meta.url)).filter((name) => name.includes(only))
const [stack, site] = await Promise.all([startStack(), startSite()])
const builds = buildExtension(stack.origin)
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
      throw error // later steps of the same file build on this one
    }
  }
  try {
    await start()
    await browser.page.goto(site.url)
    await suite({ test, stack, site, browser, restart: async () => (await browser.close(), start()) })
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
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
