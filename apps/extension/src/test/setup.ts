import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { resetSession } from '@/api/session'
import { installChrome } from './chrome'

configure({ asyncUtilTimeout: 5_000 })

// jsdom has no layout, so it lacks these.
window.matchMedia ??= (query: string) =>
  ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
Element.prototype.scrollIntoView = () => {}
Element.prototype.scrollTo = () => {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Range.prototype.getClientRects = () => [new DOMRect(10, 10, 100, 20)] as unknown as DOMRectList
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.requestIdleCallback ??= (run) => window.setTimeout(run)
globalThis.cancelIdleCallback ??= (id) => window.clearTimeout(id)
beforeEach(() => {
  installChrome()
  resetSession()
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
