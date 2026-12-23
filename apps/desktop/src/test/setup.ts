import '@/test/dom'
import { cleanup } from '@testing-library/react'
import { clearMocks } from '@tauri-apps/api/mocks'
import { resetSession } from '@/api/session'
import { queryClient } from '@/panel/query'
import { resetConnection } from '~/connection'

beforeEach(() => {
  resetSession()
  resetConnection()
  queryClient.clear()
})
afterEach(async () => {
  cleanup()
  // Listeners are taken away a moment later.
  await new Promise((resolve) => setTimeout(resolve))
  clearMocks()
  localStorage.clear()
  vi.restoreAllMocks()
})
