import { screen, waitFor } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { site, tokens, user } from '@/test/samples'

type Actor = ReturnType<typeof openSite>['actor']
const PASSWORD = 'four words are fine'

async function fillSignUp(actor: Actor, { name = 'Asha Rao', email = 'asha@example.com', password = PASSWORD } = {}) {
  await actor.type(await screen.findByLabelText('Name'), name)
  await actor.type(screen.getByLabelText('Email'), email)
  await actor.type(screen.getByLabelText('Password'), password)
  await actor.click(screen.getByRole('button', { name: 'Make my account' }))
}
async function fillSignIn(actor: Actor) {
  await actor.type(await screen.findByLabelText('Email'), 'asha@example.com')
  await actor.type(screen.getByLabelText('Password'), PASSWORD)
  await actor.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('signing up makes the account and opens it', async () => {
  const { server, router, actor } = openSite('/signup', { 'POST /auth/register': tokens() })
  await fillSignUp(actor)
  await waitFor(() => expect(router.state.location.pathname).toBe('/account'))
  const body = { full_name: 'Asha Rao', email: 'asha@example.com', password: PASSWORD }
  expect(server.calls('POST /auth/register')[0]!.body).toMatchObject(body)
})

test('mistakes are named at their fields, and nothing is sent', async () => {
  const { server, actor } = openSite('/signup')
  await screen.findByLabelText('Name')
  await actor.type(screen.getByLabelText('Email'), 'asha')
  await actor.type(screen.getByLabelText('Password'), 'short')
  await actor.click(screen.getByRole('button', { name: 'Make my account' }))
  expect(await screen.findByLabelText('Name')).toHaveAccessibleDescription('Enter your name.')
  expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/Enter your email address/)
  expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Use at least 12 characters.')
  expect(screen.getByLabelText('Name')).toHaveFocus()
  expect(server.calls('POST /auth/register')).toHaveLength(0)
})

test('an email that has an account already is said at the email', async () => {
  const taken = 'There is an account with this email already.'
  const { actor } = openSite('/signup', { 'POST /auth/register': () => fail(409, 'email_in_use', taken) })
  await fillSignUp(actor)
  await waitFor(() =>
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(expect.stringContaining(taken)),
  )
})

test('closed sign-up says so and offers no form', async () => {
  openSite('/signup', { 'GET /public/site': site({ signup_enabled: false }) })
  expect(await screen.findByText('New accounts cannot be made at the moment.')).toBeVisible()
  expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  expect(screen.getByText(/To hear when it opens again/)).toBeVisible()
})

test('sign-up that closes while somebody types says so too', async () => {
  const { server, actor } = openSite('/signup')
  server.on('POST /auth/register', () => {
    server.on('GET /public/site', site({ signup_enabled: false }))
    return fail(403, 'signup_closed', 'Sign-up is closed.')
  })
  await fillSignUp(actor)
  expect(await screen.findByText('New accounts cannot be made at the moment.')).toBeVisible()
})

test('signing in leads back to where somebody came from', async () => {
  const { router, actor } = openSite('/signin?next=%2Fdownload%3Fget%3DEDGE', { 'POST /auth/login': tokens() })
  await fillSignIn(actor)
  await waitFor(() => expect(router.state.location.pathname).toBe('/download'))
  expect(router.state.location.search).toBe('?get=EDGE')
})

test('changing from signing up to signing in keeps the way back, also in the header', async () => {
  openSite('/signup?next=%2Fpricing%3Fplan%3Dplan-pro')
  await screen.findByLabelText('Password')
  const links = screen.getAllByRole('link', { name: 'Sign in' })
  expect(links).toHaveLength(2)
  for (const link of links) expect(link).toHaveAttribute('href', '/signin?next=%2Fpricing%3Fplan%3Dplan-pro')
})

test('an address on another site is never followed', async () => {
  const { router, actor } = openSite('/signin?next=%2F%2Fevil.example', { 'POST /auth/login': tokens() })
  await fillSignIn(actor)
  await waitFor(() => expect(router.state.location.pathname).toBe('/account'))
})

test('a wrong password is said, and what was typed stays', async () => {
  const wrong = 'The email or the password is not right.'
  const { actor } = openSite('/signin', { 'POST /auth/login': () => fail(401, 'invalid_credentials', wrong) })
  await fillSignIn(actor)
  expect(await screen.findByText(wrong)).toBeVisible()
  expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com')
})

test('a forgotten password: only when there is somebody to write to', async () => {
  const { server } = openSite('/signin')
  expect(await screen.findByText(/Forgotten your password\? Write to/)).toBeVisible()
  expect(server.calls('GET /public/site')).toHaveLength(1)
})

test('without a support address nothing is promised about passwords', async () => {
  const { server } = openSite('/signin', { 'GET /public/site': site({ support_email: '' }) })
  await screen.findByLabelText('Password')
  await waitFor(() => expect(server.calls('GET /public/site')).toHaveLength(1))
  expect(screen.queryByText(/Forgotten/)).not.toBeInTheDocument()
})

test('a protected page asks to sign in and comes back', async () => {
  const { router } = openSite('/account/settings')
  await waitFor(() => expect(router.state.location.pathname).toBe('/signin'))
  expect(router.state.location.search).toBe('?next=%2Faccount%2Fsettings')
})

test('somebody who is signed in does not see the form', async () => {
  const { router } = openSite('/signin?next=%2Fpricing', {}, user())
  await waitFor(() => expect(router.state.location.pathname).toBe('/pricing'))
})
