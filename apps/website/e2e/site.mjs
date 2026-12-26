// The built website in a real Chromium with the headers it has in production, and the real backend with a database of
// its own behind it.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { mustBeOffScreen } from '../../../infrastructure/scripts/off-screen.mjs'
import { startStack } from '../../extension/e2e/stack.mjs'

mustBeOffScreen()
const root = fileURLToPath(new URL('..', import.meta.url))
const vite = fileURLToPath(new URL('../../../node_modules/vite/bin/vite.js', import.meta.url))
const conf = readFileSync(new URL('../../../infrastructure/docker/headers.website.conf', import.meta.url), 'utf8')
const headers = Object.fromEntries(
  [...conf.matchAll(/^add_header (\S+) (?:"(.+)"|(\S+)) always;/gm)].map(([, name, quoted, plain]) => [
    name.toLowerCase(),
    quoted ?? plain,
  ]),
)
if (!headers['content-security-policy']) throw new Error('The headers of the website were not found.')

/** `name` keeps two runs apart; `port` is the first of three. */
export async function startSite({ name, port, razorpay, mail, google }) {
  const website = `http://localhost:${port}`
  const out = `dist-${name}`
  const env = {
    ...process.env,
    QA_OUT_DIR: out,
    QA_WEBSITE_PORT: String(port),
    QA_BACKEND_URL: `http://127.0.0.1:${port + 1}`,
    WEBSITE_URL: website,
  }
  const built = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'error'], {
    cwd: root,
    env,
    encoding: 'utf8',
  })
  if (built.status !== 0) throw new Error(built.stderr)
  const server = spawn(process.execPath, [vite, 'preview', '--logLevel', 'error'], { cwd: root, env, stdio: 'ignore' })
  process.on('exit', () => server.kill())
  const database = `quickassist_test_${name.replaceAll('-', '_')}`
  const stack = await startStack({ port: port + 1, providerPort: port + 2, database, website, razorpay, mail, google })

  const browser = await chromium.launch({ channel: 'chromium' })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 850 },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  })
  await context.route(
    // Not the way to Google and back: `route.fetch` would follow it here, and the browser would stay where it was.
    (url) => url.origin === website && !url.pathname.startsWith('/api/'),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback()
      const response = await route.fetch()
      return route.fulfill({ response, headers: { ...response.headers(), ...headers } })
    },
  )
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  /** What went wrong without a test asking for it. */
  const problems = []
  page.on('pageerror', (error) => problems.push(String(error)))
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) problems.push(message.text())
  })

  let [passed, failed] = [0, 0]
  async function test(title, action) {
    const began = Date.now()
    try {
      await action()
      passed += 1
      console.log(`  ok    ${title} (${Date.now() - began} ms)`)
    } catch (error) {
      failed += 1
      console.log(`  FAIL  ${title}\n${error.stack.replace(/^/gm, '        ')}`)
    }
  }
  async function finish() {
    await browser.close()
    stack.stop()
    server.kill()
    rmSync(join(root, out), { recursive: true, force: true })
    console.log(`\n${passed} passed, ${failed} failed`)
    process.exitCode = failed ? 1 : 0
  }
  return { website, stack, context, page, problems, test, finish }
}

/** Changes a plan, and leaves the rest of it as it is. */
export function changePlan(stack, plan, changes) {
  const { id, name, description, is_public, price, period_days, position, is_recommended } = plan
  const { text_limit, image_limit, audio_minutes } = plan
  return stack.admin('PUT', `/plans/${id}`, {
    ...{ name, description, is_public, price, period_days, position, is_recommended },
    ...{ text_limit, image_limit, audio_minutes },
    ...changes,
  })
}
