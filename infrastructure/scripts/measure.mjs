// Measures speed, memory and processor time on this computer, with a scripted provider. `npm run measure`.
// The Windows application is the release build, if there is one. Results differ from run to run: read them as sizes.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startStack } from '../../apps/extension/e2e/stack.mjs'

const release = fileURLToPath(new URL('../../apps/desktop/src-tauri/target/release/QuickAssist.exe', import.meta.url))
const hasApp = process.platform === 'win32' && existsSync(release)
if (hasApp) process.env.QA_PROGRAM = release

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const at = (list, share) => list.toSorted((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))]
const line = (name, list) => console.log(`${name.padEnd(58)} half within ${at(list, 0.5).toFixed(0)} ms, 95% within ${at(list, 0.95).toFixed(0)} ms (${list.length})`)

/** Memory in MB that only these programs use, and their processor seconds. */
function programs(pid) {
  const script = `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
$ids = @(${pid}); do { $n = $ids.Count; $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId) } while ($ids.Count -ne $n)
$found = Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess }
@{ mb = [math]::Round(($found | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB); cpu = (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum } | ConvertTo-Json`
  return JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }))
}
async function busy(pid, seconds) {
  const before = programs(pid)
  const began = Date.now()
  await pause(seconds * 1000)
  const after = programs(pid)
  return `${after.mb} MB, ${((100 * (after.cpu - before.cpu)) / ((Date.now() - began) / 1000)).toFixed(1)}% of one processor core`
}

const stack = await startStack({ port: 8296, providerPort: 8295, database: 'quickassist_test_measure' })
const ask = async (token, message) => {
  const began = performance.now()
  const response = await fetch(`${stack.origin}/api/v1/answer/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, stream: true }),
  })
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  let first
  let text = ''
  for await (const piece of response.body.pipeThrough(new TextDecoderStream())) {
    text += piece
    if (!first && text.includes('event: delta')) first = performance.now() - began
  }
  if (!text.includes('event: done')) throw new Error('an answer broke off')
  return { first, all: performance.now() - began }
}
const signIn = async (email) => {
  const response = await fetch(`${stack.origin}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: stack.user.password }) })
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  return (await response.json()).access_token
}

try {
  console.log('Backend, one process, PostgreSQL in Docker\n')
  const token = await signIn(stack.user.email)
  const plain = []
  for (let i = 0; i < 100; i += 1) {
    const began = performance.now()
    await (await fetch(`${stack.origin}/api/v1/assistant/config`, { headers: { Authorization: `Bearer ${token}` } })).json()
    plain.push(performance.now() - began)
  }
  line('A small request', plain)
  const alone = []
  for (let i = 0; i < 40; i += 1) alone.push(await ask(token, 'Remember this'))
  line('First words of an answer, provider answers at once', alone.map(({ first }) => first))

  const people = 25
  const tokens = [token]
  for (let i = 1; i < people; i += 1) {
    const email = `person${i}@example.com`
    await stack.admin('POST', '/users', { ...stack.user, email })
    tokens.push(await signIn(email))
  }
  const before = (await stack.admin('GET', '/usage/summary')).totals
  const began = performance.now()
  const answers = (await Promise.all(tokens.map(async (one) => { const own = []; for (let i = 0; i < 8; i += 1) own.push(await ask(one, `Question ${i}`)); return own }))).flat()
  line(`The same with ${people} people at once`, answers.map(({ first }) => first))
  console.log(`${' '.repeat(58)} ${(answers.length / ((performance.now() - began) / 1000)).toFixed(0)} complete answers a second`)
  const after = (await stack.admin('GET', '/usage/summary')).totals
  console.log(`${'Every one has a usage record'.padEnd(58)} ${after.requests - before.requests === answers.length ? 'yes' : `NO: ${after.requests - before.requests} of ${answers.length}`}`)

  if (hasApp) {
    console.log('\nWindows application, release build\n')
    const { clearProfile, openApp, writeSettings } = await import('../../apps/desktop/e2e/app.mjs')
    const starts = []
    for (let i = 0; i < 5; i += 1) {
      clearProfile()
      writeSettings({ backendUrl: stack.origin, welcomed: true })
      const start = performance.now()
      const app = await openApp()
      try {
        await app.page.getByLabel('Email').waitFor()
        starts.push(performance.now() - start)
        if (i < 4) continue
        await app.page.getByLabel('Email').fill(stack.user.email)
        await app.page.getByLabel('Password', { exact: true }).fill(stack.user.password)
        await app.page.getByRole('button', { name: 'Sign in', exact: true }).click()
        await app.page.getByRole('navigation', { name: 'Places' }).waitFor()
        await pause(3_000)
        console.log(`${'Doing nothing, with WebView2'.padEnd(58)} ${await busy(app.child.pid, 20)}`)
      } finally {
        await app.close()
      }
    }
    line('From start to the sign-in form', starts)
    clearProfile()
  }
} finally {
  stack.stop()
}
process.exit(0)
