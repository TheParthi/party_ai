import { render, screen } from '@testing-library/react'
import { App } from './App'

test.each([
  [{ database: 'ok' }, /database are running/],
  [{ database: 'unavailable' }, /database is not available/],
])('shows what the backend reports', async (body, expected) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))))
  render(<App />)
  expect(await screen.findByText(expected)).toBeInTheDocument()
})
