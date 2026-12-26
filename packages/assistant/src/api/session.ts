/** Who is signed in, shared by every window of the program. Where the tokens are kept is up to the platform. */
import { useSyncExternalStore } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { platform } from '@platform'
import { ApiError, configureHttp } from '@ui/lib/http'
import type { Auth } from '@/platform'
import { applyTheme } from './theme'

export type CurrentUser = Schema<'UserOut'>

export type SessionState =
  | { status: 'restoring' }
  | { status: 'unreachable'; error: ApiError }
  | { status: 'signed-out'; reason: 'none' | 'expired' | 'signed-out' }
  | { status: 'signed-in'; user: CurrentUser }

let state: SessionState = { status: 'restoring' }
let accessToken: string | null = null
let backend = ''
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
export const getBackendUrl = () => backend || platform.defaultBackend
export const useSession = () => useSyncExternalStore(subscribeSession, getSession)

export function useCurrentUser(): CurrentUser {
  const session = useSession()
  if (session.status !== 'signed-in') throw new Error('useCurrentUser needs a signed-in user')
  return session.user
}

function show(auth: Auth | null) {
  if (!auth) return
  accessToken = auth.accessToken
  applyTheme(auth.user.theme)
  setState({ status: 'signed-in', user: auth.user })
}

async function end(reason: 'none' | 'expired' | 'signed-out') {
  accessToken = null
  setState({ status: 'signed-out', reason })
  await platform.session.forget()
}

export async function updateCurrentUser(user: CurrentUser) {
  if (accessToken) await platform.session.setAuth({ accessToken, user })
  applyTheme(user.theme)
  setState({ status: 'signed-in', user })
}

/** Get a new access token. The platform does the work, so all windows share the result. */
export async function refreshSession(): Promise<void> {
  const failed = accessToken
  let shared = await platform.session.getAuth()
  if (!shared || shared.accessToken === failed) {
    const reply = await platform.session.renew()
    if (!reply.ok) {
      const { status = 0, code = 'unknown', problem } = reply
      if ([401, 403, 409].includes(status)) await end('expired')
      throw new ApiError(status, code, problem)
    }
    shared = await platform.session.getAuth()
  }
  show(shared)
}

/** Called when a window opens, and by its "Try again" button. */
export async function restoreSession() {
  setState({ status: 'restoring' })
  const { backendUrl, canRenew } = await platform.session.load()
  backend = backendUrl
  configureHttp({ origin: backend, credentials: 'include', transport: platform.transport })
  const shared = await platform.session.getAuth()
  // A token that has expired meanwhile is renewed by the first request that needs it.
  if (shared) return show(shared)
  if (!canRenew) return setState({ status: 'signed-out', reason: 'none' })
  try {
    await refreshSession()
  } catch (error) {
    if (getSession().status === 'signed-out') return
    const failure = error instanceof ApiError ? error : new ApiError(0, 'unknown', 'The session could not be restored.')
    setState({ status: 'unreachable', error: failure })
  }
}

export async function signIn(credentials: Schema<'LoginInput'>) {
  await platform.session.signIn(credentials)
  show(await platform.session.getAuth())
}

/** Google, or whatever else the website offers. */
export async function signInWithBrowser(onCode: (code: string) => void, signal: AbortSignal) {
  await platform.session.signInWithBrowser?.(onCode, signal)
  show(await platform.session.getAuth())
}

export async function signOut() {
  await platform.session.signOut(accessToken)
  await end('signed-out')
}

/** Follow sign-in and sign-out in another window. */
export function followOtherPages() {
  platform.session.follow((auth, expired) => {
    if (auth) {
      const known = state.status === 'signed-in' && JSON.stringify(state.user) === JSON.stringify(auth.user)
      if (auth.accessToken !== accessToken || !known) show(auth)
    } else if (state.status === 'signed-in') {
      accessToken = null
      setState({ status: 'signed-out', reason: expired ? 'expired' : 'signed-out' })
    }
  })
}

export class BackendUrlError extends Error {}

/** Checks the address and leaves the old backend. Call it from a click, because Chrome asks for permission. */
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
  if (url.origin === getBackendUrl()) return
  const refused = await platform.session.refuseBackend(url.origin)
  if (refused) throw new BackendUrlError(refused)
  if (state.status === 'signed-in') await signOut().catch(() => undefined)
  await end('none')
  await platform.session.setBackend(url.origin)
  await restoreSession()
}

/** Tests only. */
export function resetSession() {
  accessToken = null
  backend = ''
  state = { status: 'restoring' }
}
