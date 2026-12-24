// Tests of the real application: the built program, the real backend, and a scripted model provider.
//   npm run test:app              all files
//   npm run test:app -- capture   only files whose name contains "capture"; several names are possible
// Build the program first: npm run build:test
import { readdirSync } from 'node:fs'
import { startStack } from '../../extension/e2e/stack.mjs'
import { clearProfile, database, openApp, ports, takesRecording, writeSettings } from './app.mjs'
import { startGate } from './gate.mjs'

const only = process.argv.length > 2 ? process.argv.slice(2) : ['']
const files = readdirSync(new URL('tests/', import.meta.url)).filter((name) => only.some((part) => name.includes(part)))
const stack = await startStack({ port: ports.backend, providerPort: ports.provider, database })
if (!takesRecording) stack.canListen = false
const gate = await startGate(ports.gate, ports.backend)
let [passed, failed, leftOut] = [0, 0, 0]
class LeftOut extends Error {}

for (const file of files) {
  const { default: suite, settings = { welcomed: true } } = await import(`./tests/${file}`)
  let app
  console.log(`\n${file}`)
  const start = async (options) => (app = await openApp(options))
  const restart = async (options) => {
    await app.close()
    return start(options)
  }
  const test = async (name, action) => {
    const began = Date.now()
    try {
      await action()
      passed += 1
      console.log(`  ok    ${name} (${Date.now() - began} ms)`)
    } catch (error) {
      if (error instanceof LeftOut) {
        leftOut += 1
        return console.log(`  LEFT OUT  ${name}: ${error.message}`)
      }
      failed += 1
      const pages = app?.context.pages() ?? []
      const seen = (await Promise.all(pages.map((page) => page.evaluate(() => document.body.innerText).catch(() => '')))).join('\n--- next window ---\n')
      console.log(`  FAIL  ${name}\n${error.stack.replace(/^/gm, '        ')}\n--- on screen ---\n${seen}\n--- log ---\n${app?.log.join('\n')}\n${app?.output()}`)
      error.reported = true
      throw error // later steps of the same file build on this one
    }
  }
  test.leaveOut = (why) => {
    throw new LeftOut(why)
  }
  try {
    await clearProfile()
    writeSettings({ backendUrl: gate.origin, ...settings })
    await suite({ test, stack, gate, app: await start(), start, restart, current: () => app })
    await test('nothing went wrong unseen', () => {
      const unexpected = app.log.filter((line) => !app.expected?.some((pattern) => pattern.test(line)))
      if (unexpected.length) throw new Error(unexpected.join('\n'))
    })
  } catch (error) {
    if (!error.reported) {
      failed += 1
      console.log(`  FAIL  ${error.stack}`)
    }
  } finally {
    // The session of the test must not stay in Credential Manager.
    await app?.invoke(app.page, 'session_forget').catch(() => undefined)
    await app?.close().catch(() => undefined)
    await clearProfile()
    gate.open()
  }
}
stack.stop()
gate.close()
console.log(`\n${passed} passed, ${failed} failed${leftOut ? `, ${leftOut} left out` : ''}`)
process.exit(failed ? 1 : 0)
