import { act, screen, waitFor, within } from '@testing-library/react'
import { openSite } from '@/test/render-app'
import { account, user } from '@/test/samples'

test('an address without a page says so and leads back', async () => {
  openSite('/this/is/not/here')
  expect(await screen.findByRole('heading', { level: 1, name: 'Where did this page go?' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Go to the first page' })).toHaveAttribute('href', '/')
  expect(document.title).toBe('Page not found | Party')
})

test('without a connection a line says so, and it goes when the connection is back', async () => {
  openSite('/help')
  await screen.findByRole('heading', { level: 1 })
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => void window.dispatchEvent(new Event('offline')))
  expect(await screen.findByText(/You are offline/)).toBeVisible()
  online.mockReturnValue(true)
  act(() => void window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument())
})

// The pages somebody can reach, each opened once.
test.each(['/', '/pricing', '/download', '/help', '/signup', '/signin', '/account', '/account/settings'])(
  '%s has one headline, a main part, a title, and no words that would not be true',
  async (path) => {
    openSite(path, { 'GET /account': account() }, path.startsWith('/account') ? user() : null)
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1))
    const main = screen.getByRole('main')
    await waitFor(() => expect(within(main).queryByText(/^Loading/)).not.toBeInTheDocument())
    expect(document.title).toMatch(/Party/)
    const words = document.body.textContent
    expect(words).not.toMatch(/quick\s?assist/i)
    expect(words).not.toMatch(/undetectable|invisible|hidden from|cheat|proctor/i)
    expect(words).not.toMatch(/undefined|NaN|\[object/)
  },
)
