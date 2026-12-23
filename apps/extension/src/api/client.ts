/** Requests to the backend. Adds the access token, and renews it once when the backend refuses it. */
import { apiUrl, readJson, send, type Query } from '@ui/lib/http'
import { getAccessToken, refreshSession } from './session'

export { ApiError } from '@ui/lib/http'

/** `transport` replaces `fetch` for a request whose progress is shown. */
export async function authorizedFetch(path: string, init: RequestInit = {}, query?: Query, transport = send): Promise<Response> {
  const attempt = () => {
    const headers = new Headers(init.headers)
    const token = getAccessToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return transport(apiUrl(path, query), { ...init, headers })
  }
  const first = await attempt()
  if (first.status !== 401) return first
  await refreshSession()
  return attempt()
}

type Options = { query?: Query; signal?: AbortSignal }

async function request<T>(method: string, path: string, body: unknown, { query, signal }: Options = {}): Promise<T> {
  const init: RequestInit = { method, signal }
  if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  return readJson<T>(await authorizedFetch(path, init, query))
}

export const api = {
  get: <T>(path: string, options?: Options) => request<T>('GET', path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: Options) => request<T>('POST', path, body, options),
  patch: <T>(path: string, body?: unknown, options?: Options) => request<T>('PATCH', path, body, options),
  delete: <T = void>(path: string, options?: Options) => request<T>('DELETE', path, undefined, options),
}
