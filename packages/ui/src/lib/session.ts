/**
 * Who is signed in to a page on the backend's own origin: the admin panel or the website.
 * The access token stays in this module's memory and is never stored. The refresh token is an HttpOnly
 * cookie that only the backend can read.
 */
import { useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { ApiError, apiUrl, readJson, send, type Query } from './http'

export type CurrentUser = Schema<'UserOut'>

export type SessionState =
  | { status: 'restoring' }
  | { status: 'unreachable'; error: ApiError }
  | { status: 'signed-out'; reason: 'none' | 'expired' | 'signed-out' }
  | { status: 'signed-in'; user: CurrentUser }

type RequestOptions = { query?: Query; signal?: AbortSignal }

type Options = {
  /** How the backend knows this page. Each has cookies of its own, so both can be signed in side by side. */
  client: 'web' | 'website'
  csrfCookie: string
  /** Forgets everything when somebody else signs in or the session ends, except for queries with `meta: { isPublic: true }`. */
  queryClient: QueryClient
  onUser?: (user: CurrentUser) => void
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function createSession({ client, csrfCookie, queryClient, onUser }: Options) {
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

  const getSession = () => state
  const getAccessToken = () => accessToken

  function useSession() {
    return useSyncExternalStore(subscribe, getSession)
  }

  /** For pages behind the sign-in check. */
  function useCurrentUser(): CurrentUser {
    const session = useSession()
    if (session.status !== 'signed-in') throw new Error('useCurrentUser needs a signed-in user')
    return session.user
  }

  /** What everybody may see stays: a part of the page that is still loading it would wait for ever. */
  function forgetPerson() {
    queryClient.removeQueries({ predicate: ({ meta }) => !meta?.isPublic })
    queryClient.getMutationCache().clear()
  }

  function begin(tokens: Schema<'TokenResponse'>) {
    // Another tab may have signed in as someone else: do not show them the previous person's data.
    if (state.status === 'signed-in' && state.user.id !== tokens.user.id) forgetPerson()
    accessToken = tokens.access_token
    onUser?.(tokens.user)
    setState({ status: 'signed-in', user: tokens.user })
  }

  function end(reason: 'none' | 'expired' | 'signed-out') {
    accessToken = null
    forgetPerson()
    setState({ status: 'signed-out', reason })
  }

  function updateCurrentUser(user: CurrentUser) {
    onUser?.(user)
    setState({ status: 'signed-in', user })
  }

  function csrfToken() {
    const found = document.cookie.split(/;\s*/).find((cookie) => cookie.startsWith(`${csrfCookie}=`))
    return found?.slice(csrfCookie.length + 1) || null
  }

  function authHeaders(): Record<string, string> {
    const token = csrfToken()
    return {
      'X-QA-Client': client,
      ...(token && { 'X-CSRF-Token': decodeURIComponent(token) }),
    }
  }

  async function requestRefresh() {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await send(apiUrl('/auth/refresh'), {
          method: 'POST',
          headers: authHeaders(),
        })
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
  function refreshSession(): Promise<void> {
    refreshing ??= (async () => {
      try {
        if (navigator.locks) await navigator.locks.request(`qa-refresh-${client}`, requestRefresh)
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
  async function restoreSession() {
    if (!csrfToken()) return end('none')
    setState({ status: 'restoring' })
    try {
      await refreshSession()
    } catch (error) {
      if (getSession().status === 'signed-out') return
      const failure =
        error instanceof ApiError ? error : new ApiError(0, 'unknown', 'The session could not be restored.')
      setState({ status: 'unreachable', error: failure })
    }
  }

  async function enter(path: string, values: object) {
    const response = await send(apiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-QA-Client': client },
      body: JSON.stringify(values),
    })
    begin(await readJson<Schema<'TokenResponse'>>(response))
  }

  const signIn = (credentials: Schema<'LoginInput'>) => enter('/auth/login', credentials)
  /** Makes an account and signs in to it. */
  const register = (values: Schema<'RegisterInput'>) => enter('/auth/register', values)

  async function signOut() {
    const headers = {
      ...authHeaders(),
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    }
    const response = await send(apiUrl('/auth/logout'), {
      method: 'POST',
      headers,
    })
    // Refused means there was no session left to end, which is what was asked for.
    if (!response.ok && ![401, 403].includes(response.status)) await readJson(response)
    end('signed-out')
  }

  /** The backend has ended it already, together with every other one of this person. */
  const endSession = () => end('signed-out')

  /** Tests only. */
  function resetSession() {
    accessToken = null
    refreshing = null
    queryClient.clear()
    setState({ status: 'restoring' })
  }

  /** Use this directly only when you need the raw response, for example to read a stream. */
  async function authorizedFetch(path: string, init: RequestInit = {}, query?: Query): Promise<Response> {
    const attempt = async () => {
      const token = getAccessToken()
      const headers = new Headers(init.headers)
      if (token) headers.set('Authorization', `Bearer ${token}`)
      return {
        token,
        response: await send(apiUrl(path, query), { ...init, headers }),
      }
    }
    const first = await attempt()
    if (first.response.status !== 401) return first.response
    // Someone else may have renewed the token while this request was on its way.
    if (getAccessToken() === first.token) await refreshSession()
    return (await attempt()).response
  }

  async function request<T>(method: string, path: string, body: unknown, { query, signal }: RequestOptions = {}) {
    const init: RequestInit = { method, signal }
    if (body !== undefined) {
      init.body = JSON.stringify(body)
      init.headers = { 'Content-Type': 'application/json' }
    }
    return readJson<T>(await authorizedFetch(path, init, query))
  }

  /** Adds the access token, and renews it once when the backend says it has expired. */
  const api = {
    get: <T>(path: string, options?: RequestOptions) => request<T>('GET', path, undefined, options),
    post: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('POST', path, body, options),
    put: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('PUT', path, body, options),
    patch: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('PATCH', path, body, options),
    delete: <T = void>(path: string, options?: RequestOptions) => request<T>('DELETE', path, undefined, options),
  }

  return {
    getSession,
    getAccessToken,
    useSession,
    useCurrentUser,
    updateCurrentUser,
    refreshSession,
    restoreSession,
    signIn,
    register,
    signOut,
    endSession,
    resetSession,
    authorizedFetch,
    api,
  }
}
