/**
 * What the extension keeps in the browser.
 *
 * `local` survives a restart, `session` lives in memory until the browser closes. Content scripts can read
 * neither: background/index.ts limits both to the extension's own pages.
 * Passwords, provider keys and the refresh token are never here. The refresh token is an HttpOnly cookie.
 */
import type { Auth } from '@/platform'
import type { Command } from './commands'

/** Set `VITE_BACKEND_URL` when building an extension for another server. */
export const DEFAULT_BACKEND: string = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8200'

export type LocalData = {
  backendUrl: string
  /** Goes with the refresh cookie; useless without it. */
  csrfToken: string | null
  /** Answers under selected text, on every site. Off keeps the shortcuts and the bar away from all pages. */
  pagesOn: boolean
  /** Match patterns of sites where the bar and the shortcuts stay away. */
  hiddenSites: string[]
  /** The bar appears as soon as text is selected. Otherwise only shortcuts and the right-click menu answer. */
  showBar: boolean
  /** Only what the user changed. Null takes the keys away from a command. */
  keys: Partial<Record<Command, string | null>>
}

export type SessionData = {
  auth: Auth | null
  signIn: WaitingSignIn | null
}
/** A sign-in that the person has yet to confirm on the website. The secret gets the session, so it is kept like a token. */
export type WaitingSignIn = { secret: string; server: string; website: string; until: number }

const LOCAL: LocalData = { backendUrl: DEFAULT_BACKEND, csrfToken: null, pagesOn: true, hiddenSites: [], showBar: false, keys: {} }

export async function getLocal(): Promise<LocalData> {
  return { ...LOCAL, ...(await chrome.storage.local.get<LocalData>(Object.keys(LOCAL) as (keyof LocalData)[])) }
}
export const setLocal = (values: Partial<LocalData>) => chrome.storage.local.set(values)

export async function getAuth(): Promise<SessionData['auth']> {
  return ((await chrome.storage.session.get('auth')) as Partial<SessionData>).auth ?? null
}
export const setAuth = (auth: SessionData['auth']) => chrome.storage.session.set({ auth })

export async function getSignIn(): Promise<SessionData['signIn']> {
  return ((await chrome.storage.session.get('signIn')) as Partial<SessionData>).signIn ?? null
}
export const setSignIn = (signIn: SessionData['signIn']) => (signIn ? chrome.storage.session.set({ signIn }) : chrome.storage.session.remove('signIn'))
