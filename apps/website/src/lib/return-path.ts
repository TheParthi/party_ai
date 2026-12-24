/** Where somebody goes after signing in. The address may come from a link on another site, so only our own pages count. */
const ENTRANCES = ['/signin', '/signup']
/** Browsers drop tabs and line breaks from an address and read a backslash as a slash. */
const TRICKS = /[\\\p{Cc}]/u

export function safePath(value: string | null | undefined, fallback = '/account') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || TRICKS.test(value)) return fallback
  let url: URL
  try {
    url = new URL(value, 'https://party.invalid')
  } catch {
    return fallback
  }
  if (url.origin !== 'https://party.invalid' || ENTRANCES.includes(url.pathname)) return fallback
  // "/..//evil.example" only becomes an address of another site when the dots are worked out.
  if (url.pathname.startsWith('//')) return fallback
  return url.pathname + url.search + url.hash
}

/** The address of an entrance that leads back to `next`. */
export const entrance = (to: '/signin' | '/signup', next?: string) =>
  next && next !== '/' && next !== '/account' ? `${to}?next=${encodeURIComponent(next)}` : to
