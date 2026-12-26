// Starts the real backend with a database of its own, the scripted provider, an administrator and a user.
// Nothing of the development database is touched. `node e2e/stack.mjs` keeps it running for work on the UI.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startProvider } from './provider.mjs'

const backend = fileURLToPath(new URL('../../backend', import.meta.url))
const python = [join(backend, '.venv/Scripts/python.exe'), join(backend, '.venv/bin/python')].find(existsSync)

/** A real model in place of the scripted one, for `6-complete.mjs`: any server with the API of OpenAI. */
const { QA_LIVE_URL, QA_LIVE_KEY, QA_LIVE_MODEL } = process.env
export const live = QA_LIVE_URL && QA_LIVE_KEY && QA_LIVE_MODEL ? { url: QA_LIVE_URL, key: QA_LIVE_KEY, model: QA_LIVE_MODEL } : null

export async function startStack({ port = 8298, providerPort = 8299, database = 'quickassist_test_browser', script, website = 'http://localhost:5200', razorpay, mail, google } = {}) {
  const configured = process.env.DATABASE_URL ?? readFileSync(join(backend, '../../.env'), 'utf8').match(/^DATABASE_URL=(.+)$/m)[1].trim()
  const url = configured.replace(/\/[^/?]+(\?|$)/, `/${database}$1`)
  const password = randomBytes(15).toString('base64url')
  const env = {
    ...process.env,
    ENVIRONMENT: 'development',
    DATABASE_URL: url,
    JWT_SECRET: randomBytes(32).toString('hex'),
    CREDENTIAL_ENCRYPTION_KEYS: `test:${randomBytes(32).toString('base64')}`,
    PROVIDER_ALLOW_PRIVATE_URLS: 'true',
    COOKIE_SECURE: 'false',
    LOG_LEVEL: 'WARNING',
    QA_ADMIN_PASSWORD: password,
    WEBSITE_URL: website,
    // Always made up, so that the keys in .env are never used. Without a stand-in for Razorpay nobody answers.
    RAZORPAY_KEY_ID: razorpay?.keyId ?? 'rzp_test_nobody',
    RAZORPAY_KEY_SECRET: razorpay?.secret ?? randomBytes(12).toString('hex'),
    RAZORPAY_API_URL: razorpay?.url ?? 'http://127.0.0.1:9',
    // Made up in the same way. It is set up, so that the programs offer it, and nobody stands in for Google unless a test does.
    GOOGLE_CLIENT_ID: google?.id ?? 'nobody.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: google?.secret ?? randomBytes(12).toString('hex'),
    GOOGLE_SIGN_IN_URL: google?.signInUrl ?? 'http://127.0.0.1:9/sign-in',
    GOOGLE_TOKEN_URL: google?.tokenUrl ?? 'http://127.0.0.1:9/token',
    // Always set, so that a test never sends a real email.
    ...(mail?.env ?? { MAIL_HOST: '', MAIL_USER: '', MAIL_PASSWORD: '', MAIL_FROM: '' }),
  }
  const run = (...args) => {
    const result = spawnSync(python, args, { cwd: backend, env, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(`${args.join(' ')}\n${result.stderr}`)
  }
  run('-c', 'import asyncio, os; from tests.conftest import recreate_database; asyncio.run(recreate_database(os.environ["DATABASE_URL"]))')
  run('-m', 'alembic', 'upgrade', 'head')
  run('-m', 'app.cli', 'create-admin', '--email', 'admin@example.com', '--name', 'Test Admin')

  const provider = await startProvider(providerPort, script)
  const server = spawn(python, ['-m', 'app.cli', 'serve', '--host', '127.0.0.1', '--port', String(port)], { cwd: backend, env, stdio: ['ignore', 'pipe', 'pipe'] })
  process.on('exit', () => server.kill())
  let log = ''
  for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (log += data))
  const origin = `http://localhost:${port}`
  for (let i = 0; ; i += 1) {
    if (await fetch(`${origin}/api/v1/health`).then((r) => r.ok, () => false)) break
    if (i === 100) throw new Error(`The backend did not start.\n${log}`)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }

  const client = async (email, secret) => {
    let token
    const call = async (method, path, body) => {
      const response = await fetch(`${origin}/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body),
      })
      const text = await response.text()
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
      return text ? JSON.parse(text) : null
    }
    token = (await call('POST', '/auth/login', { email, password: secret })).access_token
    return call
  }
  const admin = await client('admin@example.com', password)
  // The tests ask faster than a person.
  await admin('PATCH', '/settings', {
    requests_per_minute: 600,
    online_payment_enabled: razorpay !== undefined,
    ...(live && { request_timeout_seconds: 280, max_retries: 0, max_output_tokens: 300, coding_max_output_tokens: 1500 }),
  })
  const user = { email: 'asha@example.com', full_name: 'Asha Rao', password: `User-${password}` }
  const { id: userId } = await admin('POST', '/users', user)
  // They also ask more than the free plan of the extension allows. That of the Windows app is enough, and its tests look at it.
  await admin('POST', `/users/${userId}/grants`, { product: 'EXTENSION', is_unlimited: true })
  const { id } = await admin('POST', '/providers', { name: 'Scripted', provider_type: 'openai_compatible', base_url: live?.url ?? `http://127.0.0.1:${providerPort}/v1` })
  const providerKey = live?.key ?? randomBytes(16).toString('hex')
  await admin('POST', `/providers/${id}/credentials`, { api_key: providerKey })
  await admin('POST', `/providers/${id}/test`)
  await admin('POST', `/providers/${id}/enable`)
  const model = await admin('POST', '/models', {
    provider_id: id,
    model_identifier: live?.model ?? 'test-model',
    display_name: live?.model ?? 'Test model',
    // Made-up prices, to check the arithmetic.
    input_price_per_million: '100',
    output_price_per_million: '200',
    price_currency: 'INR',
    supports_image_input: true,
  })
  await admin('POST', `/models/${model.id}/validate`)
  await admin('PATCH', `/models/${model.id}`, { is_enabled: true })
  for (const { task_type, is_available } of await admin('GET', '/routing')) {
    if (is_available) await admin('PUT', `/routing/${task_type}`, { is_enabled: true, model_ids: [model.id] })
  }
  const { speech } = await admin('GET', '/assistant/config')
  // The newest record is the one seen for the first time, not the one with the latest time: the clock of Docker
  // Desktop's virtual machine can step back by most of a second.
  const seen = new Set()
  const lastUsage = async () => {
    const { items } = await admin('GET', '/usage?limit=20')
    for (const { id } of items.toReversed()) seen.add(id)
    return items.find(({ id }) => id === [...seen].at(-1))
  }
  return {
    origin,
    /** The speech model is installed on this computer. */
    canListen: speech !== null,
    admin,
    lastUsage,
    website,
    user,
    password,
    provider,
    providerKey,
    /** Must never leave the backend. */
    serverSecrets: [providerKey, password, env.JWT_SECRET, env.CREDENTIAL_ENCRYPTION_KEYS.split(':')[1]],
    client,
    log: () => log,
    stop: () => {
      server.kill()
      provider.close()
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stack = await startStack()
  console.log(`Backend ${stack.origin}\nUser    ${stack.user.email}  ${stack.user.password}\nAdmin   admin@example.com  ${stack.password}`)
  process.on('SIGINT', () => stack.stop() || process.exit())
}
