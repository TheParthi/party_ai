import { screen, waitFor } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { site, user } from '@/test/samples'

const GOOGLE = { name: 'Continue with Google' }

test.each(['/signin', '/signup'])('%s offers Google and keeps the way back', async (page) => {
  openSite(`${page}?next=%2Fpricing%3Fplan%3Dplan-pro`)
  const link = await screen.findByRole('link', GOOGLE)
  expect(link).toHaveAttribute('href', '/api/v1/auth/google?next=%2Fpricing%3Fplan%3Dplan-pro')
  expect(screen.getByText(/you agree to the/)).toBeVisible()
})

test('without keys for Google there is only the form', async () => {
  openSite('/signin', { 'GET /public/site': site({ google_sign_in: false }) })
  expect(await screen.findByLabelText('Password')).toBeVisible()
  expect(screen.queryByRole('link', GOOGLE)).not.toBeInTheDocument()
})

test('what went wrong at Google is said, and nothing that somebody wrote into the address', async () => {
  openSite('/signin?problem=use_password')
  expect(await screen.findByText(/already an account with this email address/)).toBeVisible()
  openSite('/signin?problem=Call%20this%20number')
  await waitFor(() => expect(screen.getAllByLabelText('Password').length).toBeGreaterThan(0))
  expect(screen.queryByText(/Call this number/)).not.toBeInTheDocument()
})

describe('a program that signs in through the website', () => {
  const PAGE = '/connect/3b0c'
  const ASKED = { 'GET /auth/browser/3b0c': { client: 'desktop', code: 'KX4-9TP' } }

  test('names the program, the code and the account, and signs in only after a yes', async () => {
    const { server, router, actor } = openSite(PAGE, { ...ASKED, 'POST /auth/browser/3b0c/agree': undefined }, user())
    expect(await screen.findByRole('heading', { name: 'Sign in to the Windows app?' })).toBeVisible()
    expect(screen.getByText('KX4-9TP')).toBeVisible()
    expect(screen.getByText('asha@example.com')).toBeVisible()
    expect(server.calls('POST /auth/browser/3b0c/agree')).toHaveLength(0)
    await actor.click(screen.getByRole('button', { name: 'Yes, sign in' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/connect/done'))
    expect(await screen.findByText(/Go back to the Windows app/)).toBeVisible()
  })

  test('a no ends it', async () => {
    const { server, actor } = openSite(PAGE, { ...ASKED, 'DELETE /auth/browser/3b0c': undefined }, user())
    await actor.click(await screen.findByRole('button', { name: 'No' }))
    expect(await screen.findByRole('heading', { name: 'Nobody was signed in' })).toBeVisible()
    expect(server.calls('DELETE /auth/browser/3b0c')).toHaveLength(1)
  })

  test('one that is over says what to do', async () => {
    openSite(PAGE, { 'GET /auth/browser/3b0c': () => fail(404, 'not_found', 'Over.') }, user())
    expect(await screen.findByText(/This sign-in is over/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Yes, sign in' })).not.toBeInTheDocument()
  })

  test('an answer that does not arrive can be given again', async () => {
    const { actor } = openSite(
      PAGE,
      { ...ASKED, 'POST /auth/browser/3b0c/agree': () => fail(503, 'service_unavailable', 'Later.') },
      user(),
    )
    await actor.click(await screen.findByRole('button', { name: 'Yes, sign in' }))
    expect(await screen.findByText(/Party has a problem at the moment/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Yes, sign in' })).toBeEnabled()
  })

  test('without Google, somebody signs in on the page for it first', async () => {
    const { router } = openSite(PAGE, { 'GET /public/site': site({ google_sign_in: false }) })
    await waitFor(() => expect(router.state.location.pathname).toBe('/signin'))
    expect(router.state.location.search).toBe('?next=%2Fconnect%2F3b0c')
  })

  test('with Google, somebody who is not signed in goes there at once', async () => {
    openSite(PAGE)
    const link = await screen.findByRole('link', { name: 'go on to Google' })
    expect(link).toHaveAttribute('href', '/api/v1/auth/google?next=%2Fconnect%2F3b0c')
  })
})
