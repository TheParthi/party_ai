import { act, screen, waitFor } from '@testing-library/react'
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

test('signing up says what somebody agrees to, in a tab of its own', async () => {
  openSite('/signup')
  await screen.findByLabelText('Password')
  for (const [name, to] of [
    [/^terms ?\(opens in a new tab\)$/, '/terms'],
    [/^what happens to your data ?\(opens in a new tab\)$/, '/privacy'],
  ] as const) {
    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('href', to)
    expect(link).toHaveAttribute('target', '_blank')
  }
  expect(screen.getByText(/say that you are 18 or older/)).toBeVisible()
})

describe('a forgotten password', () => {
  const SENT = 'If there is an account for asha@example.com, a link is on its way there.'
  const send = async (actor: Actor) => actor.click(await screen.findByRole('button', { name: 'Send the link' }))

  test('the address that was typed is not typed again, and the answer tells nobody who has an account', async () => {
    const { server, actor } = openSite('/signin', { 'POST /auth/forgot-password': undefined })
    await actor.type(await screen.findByLabelText('Email'), 'asha@example.com')
    await actor.click(screen.getByRole('link', { name: 'Forgotten your password?' }))
    expect(await screen.findByLabelText('Email')).toHaveValue('asha@example.com')
    await send(actor)
    expect(await screen.findByText((_, element) => element?.textContent === SENT)).toBeVisible()
    expect(server.calls('POST /auth/forgot-password')[0]!.body).toEqual({ email: 'asha@example.com' })
    expect(document.activeElement).toHaveTextContent('Check your email')

    await actor.click(screen.getByRole('button', { name: /change the address/ }))
    expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com')
  })

  test('too many links: it says how long to wait', async () => {
    const busy = Response.json(
      { error: { code: 'rate_limited', message: 'Many times', details: null, request_id: null } },
      { status: 429, headers: { 'Retry-After': '1800' } },
    )
    const { actor } = openSite('/forgot-password', { 'POST /auth/forgot-password': busy }, user())
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com'))
    await send(actor)
    expect(await screen.findByText(/Try again in 30 minutes/)).toBeVisible()
  })

  test('without emails, there is somebody to write to', async () => {
    openSite('/forgot-password', { 'GET /public/site': site({ password_links: false }) })
    const mail = await screen.findByRole('link', { name: 'help@party.example' })
    expect(mail).toHaveAttribute('href', 'mailto:help@party.example')
    expect(screen.queryByRole('button', { name: 'Send the link' })).not.toBeInTheDocument()
  })

  test('without emails and without an address, nothing is promised', async () => {
    openSite('/forgot-password', { 'GET /public/site': site({ password_links: false, support_email: '' }) })
    expect(await screen.findByText(/You cannot get a new one here yet/)).toBeVisible()
  })

  test('when the server stops sending emails, the page says whom to write to', async () => {
    const { server, actor } = openSite('/forgot-password')
    server.on('POST /auth/forgot-password', () => {
      server.on('GET /public/site', site({ password_links: false }))
      return fail(409, 'no_mail', 'Party cannot send emails at the moment.')
    })
    await actor.type(await screen.findByLabelText('Email'), 'asha@example.com')
    await send(actor)
    expect(await screen.findByRole('link', { name: 'help@party.example' })).toBeVisible()
  })
})

describe('the link for a new password', () => {
  const choose = async (actor: Actor, password = PASSWORD) => {
    await actor.type(await screen.findByLabelText('New password'), password)
    await actor.click(screen.getByRole('button', { name: 'Save the new password' }))
  }

  test('its secret leaves the address at once, and is sent with the new password', async () => {
    const { server, router, actor } = openSite('/new-password#secret-1', { 'POST /auth/reset-password': undefined })
    await screen.findByLabelText('New password')
    await waitFor(() => expect(router.state.location.hash).toBe(''))
    expect(screen.getByText(/The new password signs you out everywhere/)).toBeVisible()
    await choose(actor)
    expect(await screen.findByText('Your new password works. Sign in with it.')).toBeVisible()
    expect(screen.queryByText(/signs you out everywhere/)).not.toBeInTheDocument()
    expect(server.calls('POST /auth/reset-password')[0]!.body).toEqual({ token: 'secret-1', new_password: PASSWORD })
    expect(screen.getAllByRole('link', { name: 'Sign in' }).at(-1)).toHaveAttribute('href', '/signin')
  })

  test('a password that is too short is not sent', async () => {
    const { server, actor } = openSite('/new-password#secret-1')
    await choose(actor, 'short')
    expect(await screen.findByLabelText('New password')).toHaveAccessibleDescription('Use at least 12 characters.')
    expect(server.calls('POST /auth/reset-password')).toHaveLength(0)
  })

  test('one that was used or is old leads to a new one', async () => {
    const old = () => fail(400, 'link_not_valid', 'This link no longer works. Ask for a new one.')
    const { router, actor } = openSite('/new-password#secret-1', { 'POST /auth/reset-password': old })
    await choose(actor)
    expect(await screen.findByText('A link works once, and for 30 minutes.')).toBeVisible()
    // The newer link is opened in the same tab.
    await act(() => router.navigate('/new-password#secret-2'))
    expect(await screen.findByLabelText('New password')).toHaveValue('')
  })

  test('without its secret, the page says so', async () => {
    openSite('/new-password')
    expect(await screen.findByText('This link is not complete')).toBeVisible()
    expect(screen.queryByText(/signs you out everywhere/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute('href', '/forgot-password')
  })

  test('somebody who was signed in here is signed out, as everywhere', async () => {
    const { router, actor } = openSite('/new-password#secret-1', { 'POST /auth/reset-password': undefined }, user())
    await screen.findByRole('link', { name: 'Your account' })
    await choose(actor)
    await actor.click((await screen.findAllByRole('link', { name: 'Sign in' })).at(-1)!)
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/signin')
  })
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
