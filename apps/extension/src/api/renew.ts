/**
 * Exchanging the refresh cookie for a new access token.
 *
 * Only the service worker does this. The backend accepts each cookie once, and the popup may close at any moment:
 * when that happens between the backend's answer and Chrome keeping the new cookie, the session is lost.
 */
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, configureHttp, readJson, send } from '@ui/lib/http'
import type { Reply } from '@/shared/messages'
import { getLocal, setAuth, setLocal } from '@/shared/storage'

type Tokens = Schema<'TokenResponse'>

export const CLIENT = { 'X-QA-Client': 'extension' }

export async function csrfHeaders(): Promise<Record<string, string>> {
  const { csrfToken } = await getLocal()
  return csrfToken ? { ...CLIENT, 'X-CSRF-Token': csrfToken } : CLIENT
}

export async function keepTokens(tokens: Tokens) {
  await setLocal({ csrfToken: tokens.csrf_token ?? null })
  await setAuth({ accessToken: tokens.access_token, user: tokens.user })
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
