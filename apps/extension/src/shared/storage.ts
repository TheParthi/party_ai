/**
 * What the extension keeps in the browser.
 *
 * `local` survives a restart, `session` lives in memory until the browser closes. Content scripts can read
 * neither: background/index.ts limits both to the extension's own pages.
 * Passwords, provider keys and the refresh token are never here. The refresh token is an HttpOnly cookie.
 */
import type { Schema } from '@quickassist/shared-types'

/** Set `VITE_BACKEND_URL` when building an extension for another server. */
export const DEFAULT_BACKEND: string = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8200'

export type LocalData = {
  backendUrl: string
  /** Goes with the refresh cookie; useless without it. */
  csrfToken: string | null
  /** Match patterns of sites where the button on selected text stays away. */
  hiddenSites: string[]
}

export type SessionData = {
  auth: { accessToken: string; user: Schema<'UserOut'> } | null
}

const LOCAL: LocalData = { backendUrl: DEFAULT_BACKEND, csrfToken: null, hiddenSites: [] }

export async function getLocal(): Promise<LocalData> {
  return { ...LOCAL, ...(await chrome.storage.local.get<LocalData>(Object.keys(LOCAL) as (keyof LocalData)[])) }
}
export const setLocal = (values: Partial<LocalData>) => chrome.storage.local.set(values)

export async function getAuth(): Promise<SessionData['auth']> {
  return ((await chrome.storage.session.get('auth')) as Partial<SessionData>).auth ?? null
}
export const setAuth = (auth: SessionData['auth']) => chrome.storage.session.set({ auth })
