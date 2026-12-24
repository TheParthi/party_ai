import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { useDocumentTitle } from '@quickassist/ui/lib/use-document-title'

type Options = {
  /** Only for the person who opened it, or no page at all: search engines leave it out. */
  unlisted?: boolean
}

/** Every page says in the tab and to search engines what it is. */
export function usePage(title: string, description: string, { unlisted = false }: Options = {}) {
  const { pathname } = useLocation()
  useDocumentTitle(title)
  useEffect(() => {
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
  }, [description])
  useEffect(() => {
    // Known when the site was built for a public address (search-engines.ts).
    const address = import.meta.env.PUBLIC_ADDRESS as string | undefined
    if (!address || unlisted) return
    // What follows the "?" makes no other page.
    const canonical = document.createElement('link')
    canonical.rel = 'canonical'
    canonical.href = address + pathname
    document.head.append(canonical)
    return () => canonical.remove()
  }, [pathname, unlisted])
  useEffect(() => {
    if (!unlisted) return
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.append(robots)
    return () => robots.remove()
  }, [unlisted])
}
