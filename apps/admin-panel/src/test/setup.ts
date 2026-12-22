import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { resetSession } from '@/lib/session'

// The first test of a page also loads that page's code, which can take over a second on a busy machine.
configure({ asyncUtilTimeout: 5_000 })

// jsdom has no layout, so it lacks these. Radix and the theme call them.
window.matchMedia ??= (query: string) =>
  ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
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
  document.cookie = 'qa_csrf=; max-age=0; path=/'
  localStorage.clear()
  vi.unstubAllGlobals()
})
