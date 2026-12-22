/** The one API client. Adds the access token, and renews it once when the backend says it has expired. */
import { apiUrl, readJson, send, type Query } from './http'
import { getAccessToken, refreshSession } from './session'

export { ApiError } from './http'

type Options = { query?: Query; signal?: AbortSignal }

/** Use this directly only when you need the raw response, for example to read a stream. */
export async function authorizedFetch(path: string, init: RequestInit = {}, query?: Query): Promise<Response> {
  const attempt = async () => {
    const token = getAccessToken()
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return { token, response: await send(apiUrl(path, query), { ...init, headers }) }
  }
  const first = await attempt()
  if (first.response.status !== 401) return first.response
  // Someone else may have renewed the token while this request was on its way.
  if (getAccessToken() === first.token) await refreshSession()
  return (await attempt()).response
}

async function request<T>(method: string, path: string, body: unknown, { query, signal }: Options = {}) {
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
  put: <T>(path: string, body?: unknown, options?: Options) => request<T>('PUT', path, body, options),
  patch: <T>(path: string, body?: unknown, options?: Options) => request<T>('PATCH', path, body, options),
  delete: <T = void>(path: string, options?: Options) => request<T>('DELETE', path, undefined, options),
}
