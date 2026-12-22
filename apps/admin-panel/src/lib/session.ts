/**
 * Who is signed in. The access token stays in this module's memory and is never stored.
 * The refresh token is an HttpOnly cookie that only the backend can read.
 */
import { useSyncExternalStore } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, readJson, send } from './http'
import { queryClient } from './query-client'
import { applyTheme } from './theme'

export type CurrentUser = Schema<'UserOut'>

export type SessionState =
  | { status: 'restoring' }
  | { status: 'unreachable'; error: ApiError }
  | { status: 'signed-out'; reason: 'none' | 'expired' | 'signed-out' }
  | { status: 'signed-in'; user: CurrentUser }

let state: SessionState = { status: 'restoring' }
let accessToken: string | null = null
let refreshing: Promise<void> | null = null
const listeners = new Set<() => void>()

function setState(next: SessionState) {
  state = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getSession = () => state
export const getAccessToken = () => accessToken

export function useSession() {
  return useSyncExternalStore(subscribe, getSession)
}

/** For pages behind the sign-in check. */
export function useCurrentUser(): CurrentUser {
  const session = useSession()
  if (session.status !== 'signed-in') throw new Error('useCurrentUser needs a signed-in user')
  return session.user
}

function begin(tokens: Schema<'TokenResponse'>) {
  // Another tab may have signed in as someone else: do not show them the previous person's data.
  if (state.status === 'signed-in' && state.user.id !== tokens.user.id) queryClient.clear()
  accessToken = tokens.access_token
  applyTheme(tokens.user.theme)
  setState({ status: 'signed-in', user: tokens.user })
}

function end(reason: 'none' | 'expired' | 'signed-out') {
  accessToken = null
  queryClient.clear()
  setState({ status: 'signed-out', reason })
}

export function updateCurrentUser(user: CurrentUser) {
  applyTheme(user.theme)
  setState({ status: 'signed-in', user })
}

function csrfToken() {
  return document.cookie.match(/(?:^|;\s*)qa_csrf=([^;]+)/)?.[1] ?? null
}

function csrfHeaders(): Record<string, string> {
  const token = csrfToken()
  return token ? { 'X-CSRF-Token': decodeURIComponent(token) } : {}
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function requestRefresh() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await send(apiUrl('/auth/refresh'), { method: 'POST', headers: csrfHeaders() })
      return begin(await readJson<Schema<'TokenResponse'>>(response))
    } catch (error) {
      // Another tab has just replaced the cookies. The next attempt sends the new pair.
      const raced = error instanceof ApiError && ['refresh_in_progress', 'csrf_failed'].includes(error.code)
      if (!raced || attempt === 4) throw error
      await pause(250 * attempt)
    }
  }
}

/** Get a new access token. Calls made at the same time share one request, across tabs where possible. */
export function refreshSession(): Promise<void> {
  refreshing ??= (async () => {
    try {
      if (navigator.locks) await navigator.locks.request('qa-refresh', requestRefresh)
      else await requestRefresh()
    } catch (error) {
      if (error instanceof ApiError && [401, 403, 409].includes(error.status)) end('expired')
      throw error
    }
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

/** Called once when the page loads, and again from the "Try again" button. */
export async function restoreSession() {
  if (!csrfToken()) return end('none')
  setState({ status: 'restoring' })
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  })
  begin(await readJson<Schema<'TokenResponse'>>(response))
}

export async function signOut() {
  const headers = { ...csrfHeaders(), ...(accessToken && { Authorization: `Bearer ${accessToken}` }) }
  const response = await send(apiUrl('/auth/logout'), { method: 'POST', headers })
  // Refused means there was no session left to end, which is what was asked for.
  if (!response.ok && ![401, 403].includes(response.status)) await readJson(response)
  end('signed-out')
}

/** Tests only. */
export function resetSession() {
  accessToken = null
  refreshing = null
  queryClient.clear()
  setState({ status: 'restoring' })
}
