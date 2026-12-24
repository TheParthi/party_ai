import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { queryClient } from '@/lib/query-client'
import { resetSession } from '@/lib/session'

// The first test of a page also loads that page's code, which can take over a second on a busy machine.
configure({ asyncUtilTimeout: 5_000 })

// The tests see the site with reduced motion, so no demo has to be waited for.
window.matchMedia = (query: string) =>
  ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList
// jsdom has no layout, so it lacks these.
Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.releasePointerCapture = () => {}
window.scrollTo = () => {}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup()
  resetSession()
  queryClient.clear()
  document.cookie = 'qa_site_csrf=; max-age=0; path=/'
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
