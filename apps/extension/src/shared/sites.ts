/** Sites as Chrome's match patterns. Party is on every site from installation; the user can hide it on some, see Settings. */

/** Null for pages that are not websites, and while Chrome hides the address from us. */
export const sitePattern = (url: string | undefined) => (url && /^https?:/.test(url) ? `${new URL(url).origin}/*` : null)

export const siteName = (pattern: string) => pattern.replace(/^https:\/\//, '').replace(/\/\*$/, '')
