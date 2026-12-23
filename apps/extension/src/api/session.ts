/**
 * Who is signed in, shared by every page of the extension.
 *
 * - The refresh token is an HttpOnly cookie of the backend. No script here can read it.
 * - The access token lasts minutes and lives in `chrome.storage.session`: in memory, for our own pages only.
 * - The CSRF token is stored on disk so that the cookie can be used again after a browser restart.
 */
import { useSyncExternalStore } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, configureHttp, readJson, send } from '@ui/lib/http'
import { sendToBackground } from '@/shared/messages'
import { DEFAULT_BACKEND, getAuth, getLocal, setAuth, setLocal, type SessionData } from '@/shared/storage'
import { CLIENT, csrfHeaders, forgetTokens, keepTokens } from './renew'
import { applyTheme } from './theme'

export type CurrentUser = Schema<'UserOut'>

export type SessionState =
  | { status: 'restoring' }
  | { status: 'unreachable'; error: ApiError }
  | { status: 'signed-out'; reason: 'none' | 'expired' | 'signed-out' }
  | { status: 'signed-in'; user: CurrentUser }

let state: SessionState = { status: 'restoring' }
let accessToken: string | null = null
let backend = DEFAULT_BACKEND
const listeners = new Set<() => void>()

function setState(next: SessionState) {
  state = next
  for (const listener of listeners) listener()
}
export function subscribeSession(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const getSession = () => state
export const getAccessToken = () => accessToken
export const getBackendUrl = () => backend
export const useSession = () => useSyncExternalStore(subscribeSession, getSession)

export function useCurrentUser(): CurrentUser {
  const session = useSession()
  if (session.status !== 'signed-in') throw new Error('useCurrentUser needs a signed-in user')
  return session.user
}

function show(auth: SessionData['auth']) {
  if (!auth) return
  accessToken = auth.accessToken
  applyTheme(auth.user.theme)
  setState({ status: 'signed-in', user: auth.user })
}

async function end(reason: 'none' | 'expired' | 'signed-out') {
  accessToken = null
  setState({ status: 'signed-out', reason })
  await forgetTokens()
}

export async function updateCurrentUser(user: CurrentUser) {
  if (accessToken) await setAuth({ accessToken, user })
  applyTheme(user.theme)
  setState({ status: 'signed-in', user })
}

/** Get a new access token. The service worker does the work, so all pages share the result. */
export async function refreshSession(): Promise<void> {
  const failed = accessToken
  let shared = await getAuth()
  if (!shared || shared.accessToken === failed) {
    const reply = await sendToBackground({ type: 'renew-session' })
    if (!reply.ok) {
      const { status = 0, code = 'unknown', problem } = reply
      if ([401, 403, 409].includes(status)) await end('expired')
      throw new ApiError(status, code, problem)
    }
    shared = await getAuth()
  }
  show(shared)
}

/** Called when a page of the extension opens, and by its "Try again" button. */
export async function restoreSession() {
  setState({ status: 'restoring' })
  const { backendUrl, csrfToken } = await getLocal()
  backend = backendUrl
  configureHttp({ origin: backend, credentials: 'include' })
  const shared = await getAuth()
  // A token that has expired meanwhile is renewed by the first request that needs it.
  if (shared) return show(shared)
  if (!csrfToken) return setState({ status: 'signed-out', reason: 'none' })
  try {
    await refreshSession()
  } catch (error) {
    if (getSession().status === 'signed-out') return
    const failure = error instanceof ApiError ? error : new ApiError(0, 'unknown', 'The session could not be restored.')
    setState({ status: 'unreachable', error: failure })
  }
}

export async function signIn(credentials: Schema<'LoginInput'>) {
  const response = await send(apiUrl('/auth/login'), {
    method: 'POST',
    headers: { ...CLIENT, 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  })
  await keepTokens(await readJson<Schema<'TokenResponse'>>(response))
  show(await getAuth())
}

export async function signOut() {
  const headers = { ...(await csrfHeaders()), ...(accessToken && { Authorization: `Bearer ${accessToken}` }) }
  const response = await send(apiUrl('/auth/logout'), { method: 'POST', headers })
  // Refused means there was no session left to end, which is what was asked for.
  if (!response.ok && ![401, 403].includes(response.status)) await readJson(response)
  await end('signed-out')
}

/** Follow sign-in and sign-out in another window. */
export function followOtherPages() {
  chrome.storage.session.onChanged.addListener((changes) => {
    if (!changes.auth) return
    const auth = changes.auth.newValue as SessionData['auth'] | undefined
    if (auth) {
      if (auth.accessToken !== accessToken) show(auth)
    } else if (state.status === 'signed-in') {
      accessToken = null
      setState({ status: 'signed-out', reason: 'signed-out' })
    }
  })
}

export class BackendUrlError extends Error {}

/** Checks the address, asks Chrome for access to it, and leaves the old backend. Call it from a click. */
export async function changeBackend(input: string) {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new BackendUrlError('Enter a full address, such as https://assistant.example.com.')
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new BackendUrlError('Use https. Only an address on this computer may use http.')
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new BackendUrlError('Enter only the address of the server, without a path.')
  }
  if (url.origin === backend) return
  if (!(await chrome.permissions.request({ origins: [`${url.origin}/*`] }))) {
    throw new BackendUrlError('Chrome needs your permission to contact this server.')
  }
  if (state.status === 'signed-in') await signOut().catch(() => undefined)
  await end('none')
  await setLocal({ backendUrl: url.origin })
  await restoreSession()
}

/** Tests only. */
export function resetSession() {
  accessToken = null
  backend = DEFAULT_BACKEND
  state = { status: 'restoring' }
}
