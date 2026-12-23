/** The sites where the button on selected text may appear, as Chrome's match patterns. */
import { getLocal } from './storage'

export const ALL_SITES = '<all_urls>'

/** What the user has allowed, without the access every copy of the extension has to its own backend. */
export async function allowedSites(): Promise<string[]> {
  const { backendUrl } = await getLocal()
  const own = new Set([`${new URL(backendUrl).origin}/*`, ...(chrome.runtime.getManifest().host_permissions ?? [])])
  const { origins = [] } = await chrome.permissions.getAll()
  return origins.filter((origin) => !own.has(origin))
}

/** Null for pages that are not websites, and while Chrome hides the address from us. */
export const sitePattern = (url: string | undefined) => (url && /^https?:/.test(url) ? `${new URL(url).origin}/*` : null)

export const siteName = (pattern: string) => pattern.replace(/^https:\/\//, '').replace(/\/\*$/, '')
