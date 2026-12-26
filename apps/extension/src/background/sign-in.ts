/**
 * Signing in on the website. The person confirms there, in a tab of the browser, and the panel that asked may be hidden or
 * gone by then. So the service worker keeps the secret that gets the session, and it can finish without the panel: when
 * the website says it is done, when a panel asks, or when one is opened later. No page ever gets the secret.
 */
import type { Reply } from '@/platform'
import { logError } from '@/shared/log'
import { ApiError, apiUrl, configureHttp, readJson, send } from '@ui/lib/http'
import { CLIENT, keepTokens, type Tokens } from '~/api/tokens'
import type { SignInBegun } from '~/shared/messages'
import { getAuth, getLocal, getSignIn, setSignIn } from '~/shared/storage'

type Begun = { secret: string; url: string; code: string; expires_in: number }

const failed = (error: unknown): Reply & { ok: false } => {
  if (error instanceof ApiError) return { ok: false, problem: error.message, status: error.status, code: error.code }
  logError('sign in', error)
  return { ok: false, problem: 'The sign-in page could not be opened. Try again.' }
}
const over: Reply = { ok: false, status: 410, code: 'sign_in_over', problem: 'This sign-in is over. Start again.' }

async function contact() {
  const { backendUrl } = await getLocal()
  configureHttp({ origin: backendUrl, credentials: 'include' })
  return backendUrl
}
const post = (path: string, body?: object) =>
  send(apiUrl(path), { method: 'POST', headers: { ...CLIENT, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })

/** `opener` is the tab the person comes back to when the new one is closed. */
export async function beginSignIn(opener: number | null): Promise<SignInBegun> {
  try {
    const server = await contact()
    const [begun, site] = await Promise.all([
      post('/auth/browser').then((response) => readJson<Begun>(response)),
      send(apiUrl('/public/site'), { headers: CLIENT }).then((response) => readJson<{ website_url: string }>(response)),
    ])
    const page = new URL(begun.url)
    // The server names its website in one place. Nothing else is opened, whatever the answer says.
    if (!/^https?:$/.test(page.protocol) || page.origin !== new URL(site.website_url).origin) throw new Error('This is not the website of the server.')
    await setSignIn({ secret: begun.secret, server, website: page.origin, until: Date.now() + begun.expires_in * 1000 })
    await chrome.tabs.create({ url: page.href, ...(opener !== null && { openerTabId: opener }) })
    return { ok: true, code: begun.code }
  } catch (error) {
    await setSignIn(null)
    return failed(error)
  }
}

async function exchange(): Promise<Reply> {
  const waiting = await getSignIn()
  // Finished already, by whoever was first.
  if (!waiting) return (await getAuth()) ? { ok: true } : over
  if (waiting.until < Date.now() || waiting.server !== (await contact())) {
    await setSignIn(null)
    return over
  }
  try {
    await keepTokens(await readJson<Tokens>(await post('/auth/browser/finish', { secret: waiting.secret })))
    return { ok: true }
  } catch (error) {
    if (error instanceof ApiError && error.status === 410) await setSignIn(null)
    return failed(error)
  }
}

let running: Promise<Reply> | null = null
/** The server gives the session once, so everyone who asks meanwhile gets the same result. */
export function finishSignIn(): Promise<Reply> {
  running ??= exchange().finally(() => (running = null))
  return running
}

/** A session that is on its way already is kept: the person has confirmed it. */
export async function cancelSignIn() {
  await running
  await setSignIn(null)
}

/** The website shows this page once the person has confirmed. */
export async function watchForSignIn(address: string | undefined) {
  if (!address?.includes('/connect/done')) return
  const waiting = await getSignIn()
  const { origin, pathname } = new URL(address)
  if (waiting && origin === waiting.website && pathname.replace(/\/$/, '') === '/connect/done') await finishSignIn()
}
