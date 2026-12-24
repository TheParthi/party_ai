import { act, screen, waitFor, within } from '@testing-library/react'
import { openSite } from '@/test/render-app'
import { account, site, user } from '@/test/samples'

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
const PAGES = [
  ...['/', '/pricing', '/download', '/help', '/about', '/contact', '/terms', '/privacy', '/refunds'],
  ...['/signup', '/signin', '/forgot-password', '/new-password', '/account', '/account/settings'],
]
test.each(PAGES)('%s has one headline, a main part, a title, and no words that would not be true', async (path) => {
  openSite(path, { 'GET /account': account() }, path.startsWith('/account') ? user() : null)
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1))
  const main = screen.getByRole('main')
  await waitFor(() => expect(within(main).queryByText(/^Loading/)).not.toBeInTheDocument())
  expect(document.title).toMatch(/Party/)
  const words = document.body.textContent
  expect(words).not.toMatch(/quick\s?assist/i)
  expect(words).not.toMatch(/undetectable|invisible|hidden from|cheat|proctor/i)
  expect(words).not.toMatch(/undefined|NaN|\[object/)
})

test('every link at the foot leads to a page, and the owner is named', async () => {
  const { router, actor } = openSite('/')
  const foot = await screen.findByRole('contentinfo')
  expect(await within(foot).findByText('Party is run by Asha Rao Software.')).toBeVisible()
  const links = within(foot)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'))
  expect(links).toEqual(['/pricing', '/download', '/help', '/about', '/contact', '/terms', '/privacy', '/refunds'])
  for (const path of links) {
    await actor.click(within(foot).getAllByRole('link')[links.indexOf(path)]!)
    await waitFor(() => expect(router.state.location.pathname).toBe(path))
    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Where did this page go?')
  }
})

test('without an owner the foot names nobody', async () => {
  const { server } = openSite('/help', { 'GET /public/site': site({ business_name: '' }) })
  await waitFor(() => expect(server.calls('GET /public/site')).toHaveLength(1))
  await screen.findByRole('heading', { level: 1 })
  expect(screen.queryByText(/is run by/)).not.toBeInTheDocument()
})

describe('search engines', () => {
  const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content')
  const addresses = () =>
    [...document.querySelectorAll('link[rel="canonical"]')].map((link) => link.getAttribute('href'))
  afterEach(() => vi.unstubAllEnvs())

  test('hear the one address of a page, without what follows the question mark', async () => {
    vi.stubEnv('PUBLIC_ADDRESS', 'https://party.example')
    const { actor } = openSite('/download?get=EDGE')
    await waitFor(() => expect(addresses()).toEqual(['https://party.example/download']))
    await actor.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Terms' }))
    await waitFor(() => expect(addresses()).toEqual(['https://party.example/terms']))
  })

  test('hear no address of a page that is not for them', async () => {
    vi.stubEnv('PUBLIC_ADDRESS', 'https://party.example')
    openSite('/new-password')
    await waitFor(() => expect(robots()).toBe('noindex'))
    expect(addresses()).toEqual([])
  })

  test('hear none as long as the website stands on a computer of ours', async () => {
    openSite('/help')
    await screen.findByRole('heading', { level: 1 })
    expect(addresses()).toEqual([])
  })

  test('leave out what is no page, and take the next one', async () => {
    const { actor } = openSite('/this/is/not/here')
    await waitFor(() => expect(robots()).toBe('noindex'))
    await actor.click(await screen.findByRole('link', { name: 'Go to the first page' }))
    await waitFor(() => expect(robots()).toBeUndefined())
  })
})
