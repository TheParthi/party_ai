import { screen, waitFor, within } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { FILE, site, user } from '@/test/samples'

const windows = () => screen.findByRole('region', { name: 'On Windows' })
/** What the browser was told to save. */
let saved: string[]

beforeEach(() => {
  saved = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:party', revokeObjectURL: () => {} }))
})

test('visitors see version, size and checksum, and are led to sign up', async () => {
  const { server } = openSite('/download')
  const section = await windows()
  expect(within(section).getByText(/Version 0\.15\.1/)).toBeVisible()
  expect(within(section).getByText(site().products[1]!.downloads[0]!.sha256)).toBeVisible()
  const link = within(section).getByRole('link', { name: 'Sign up to download' })
  expect(link).toHaveAttribute('href', '/signup?next=%2Fdownload%3Fget%3DWINDOWS')
  expect(server.calls('GET /downloads/WINDOWS')).toHaveLength(0)
})

test('somebody who is signed in gets the file, checked', async () => {
  const { server, actor } = openSite('/download', { 'GET /downloads/WINDOWS': () => new Response(FILE) }, user())
  await actor.click(await screen.findByRole('button', { name: 'Download for Windows' }))
  expect(await screen.findByText(/Party-Setup-0\.15\.1\.exe is in your Downloads folder/)).toBeVisible()
  expect(screen.getByText(/It was checked and is complete/)).toBeVisible()
  expect(saved).toEqual(['Party-Setup-0.15.1.exe'])
  expect(server.calls('GET /downloads/WINDOWS')[0]!.headers.get('Authorization')).toBe('Bearer access-1')
})

test('a file that arrives damaged is not saved', async () => {
  const { actor } = openSite('/download', { 'GET /downloads/WINDOWS': () => new Response('hellO') }, user())
  await actor.click(await screen.findByRole('button', { name: 'Download for Windows' }))
  expect(await screen.findByText(/arrived damaged and was not saved/)).toBeVisible()
  expect(saved).toEqual([])
})

test('a download that fails says so and can be repeated', async () => {
  const routes = { 'GET /downloads/WINDOWS': () => fail(503, 'unavailable', 'Disk is gone') }
  const { server, actor } = openSite('/download', routes, user())
  await actor.click(await screen.findByRole('button', { name: 'Download for Windows' }))
  expect(await screen.findByText(/Party has a problem at the moment/)).toBeVisible()
  server.on('GET /downloads/WINDOWS', () => new Response(FILE))
  await actor.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(saved).toHaveLength(1))
})

test('Edge has a package of its own', async () => {
  const { router, actor } = openSite('/download?get=CHROME', {}, user())
  expect(await screen.findByRole('region', { name: 'In Chrome' })).toBeVisible()
  await actor.click(screen.getByRole('button', { name: 'I use Edge' }))
  expect(await screen.findByRole('region', { name: 'In Edge' })).toBeVisible()
  expect(router.state.location.search).toBe('?get=EDGE')
})

test('with a store page, the extension comes from the store', async () => {
  const store_url = 'https://chromewebstore.google.com/detail/party/abc'
  openSite('/download', { 'GET /public/site': site({ extension: { store_url } }) })
  expect(await screen.findByRole('link', { name: 'Open the store page' })).toHaveAttribute('href', store_url)
  expect(screen.queryByText(/Load unpacked/)).not.toBeInTheDocument()
})

test('a package that is not there yet says so', async () => {
  openSite('/download', { 'GET /public/site': site({ desktop: { downloads: [] } }) }, user())
  expect(within(await windows()).getByText(/not available yet/)).toBeVisible()
})

test('a phone is told to use a computer', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile')
  openSite('/download')
  expect(await screen.findByText(/Party runs on computers/)).toBeVisible()
})
