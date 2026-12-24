import { useEffect } from 'react'
import { useDocumentTitle } from '@quickassist/ui/lib/use-document-title'

/** Every page says in the tab and to search engines what it is. */
export function usePage(title: string, description: string) {
  useDocumentTitle(title)
  useEffect(() => {
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
  }, [description])
}
