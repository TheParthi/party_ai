import '@/test/dom'
import { cleanup } from '@testing-library/react'
import { resetSession } from '@/api/session'
import { installChrome } from './chrome'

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
