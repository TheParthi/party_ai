/**
 * The session of the extension.
 *
 * - The refresh token is an HttpOnly cookie of the backend. No script here can read it.
 * - The access token lasts minutes and lives in `chrome.storage.session`: in memory, for our own pages only.
 * - The CSRF token is stored on disk so that the cookie can be used again after a browser restart.
 *
 * Only the service worker exchanges the cookie for a new access token. The backend accepts each cookie once, and the popup
 * may close at any moment: when that happens between the backend's answer and Chrome keeping the new cookie, the session
 * is lost.
 */
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, configureHttp, readJson, send } from '@ui/lib/http'
import type { Reply } from '~/shared/messages'
import { getLocal, setAuth, setLocal, setSignIn } from '~/shared/storage'

export type Tokens = Schema<'TokenResponse'>

export const CLIENT = { 'X-QA-Client': 'extension' }

export async function csrfHeaders(): Promise<Record<string, string>> {
  const { csrfToken } = await getLocal()
  return csrfToken ? { ...CLIENT, 'X-CSRF-Token': csrfToken } : CLIENT
}

export async function keepTokens(tokens: Tokens) {
  await setLocal({ csrfToken: tokens.csrf_token ?? null })
  await setAuth({ accessToken: tokens.access_token, user: tokens.user })
  // Whoever is signed in now, a sign-in that still waits on the website must not replace them.
  await setSignIn(null)
}

export async function forgetTokens() {
  await setLocal({ csrfToken: null })
  // Also drops captured images and selected text that no panel has taken yet.
  await chrome.storage.session.clear()
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function exchange(): Promise<Reply> {
  configureHttp({ origin: (await getLocal()).backendUrl, credentials: 'include' })
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await send(apiUrl('/auth/refresh'), { method: 'POST', headers: await csrfHeaders() })
      await keepTokens(await readJson<Tokens>(response))
      return { ok: true }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      if (error.code === 'refresh_in_progress' && attempt < 4) await pause(250 * attempt)
      else {
        if ([401, 403, 409].includes(error.status)) await forgetTokens()
        return { ok: false, problem: error.message, status: error.status, code: error.code }
      }
    }
  }
}

let running: Promise<Reply> | null = null
/** Everyone who asks while an exchange is under way gets its result. */
export function renewSession(): Promise<Reply> {
  running ??= exchange().finally(() => (running = null))
  return running
}

export async function signIn(credentials: Schema<'LoginInput'>) {
  const response = await send(apiUrl('/auth/login'), {
    method: 'POST',
    headers: { ...CLIENT, 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  })
  await keepTokens(await readJson<Tokens>(response))
}

export async function signOut(accessToken: string | null) {
  const headers = { ...(await csrfHeaders()), ...(accessToken && { Authorization: `Bearer ${accessToken}` }) }
  const response = await send(apiUrl('/auth/logout'), { method: 'POST', headers })
  // Refused means there was no session left to end, which is what was asked for.
  if (!response.ok && ![401, 403].includes(response.status)) await readJson(response)
}
