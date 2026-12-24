import { screen, waitFor, within } from '@testing-library/react'
import { NAVIGATION } from './app/navigation'
import { getAccessToken } from './lib/session'
import { auditEntry, fail, overview, page, tokens, user } from './test/mock-api'
import { openApp } from './test/render-app'

const signInHeading = { name: 'Sign in to the console' }

async function fillSignIn(actor: ReturnType<typeof openApp>['user']) {
  await actor.type(await screen.findByLabelText('Email'), 'owner@example.com')
  await actor.type(screen.getByLabelText('Password'), 'correct horse battery')
  await actor.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('signing in', () => {
  test('a signed-out visitor is sent to sign in, then back to the page they asked for', async () => {
    const { server, router, user: actor } = openApp(
      '/audit-logs',
      { 'POST /auth/login': tokens(), 'GET /audit-logs': page([auditEntry()]) },
      { as: null },
    )
    expect(await screen.findByRole('heading', signInHeading)).toBeInTheDocument()
    expect(server.calls('POST /auth/refresh')).toHaveLength(0)

    await fillSignIn(actor)
    expect(await screen.findByRole('heading', { name: 'Audit Logs' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/audit-logs')
    expect(server.calls('GET /audit-logs')[0]?.headers.get('Authorization')).toBe('Bearer access-1')
    // The token must never reach storage that scripts can read later.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('access-1')
  })

  test('shows why signing in failed', async () => {
    const { server, user: actor } = openApp(
      '/login',
      {
        'POST /auth/login': () => fail(401, 'invalid_credentials', 'The email or password is not correct.'),
      },
      { as: null },
    )
    await fillSignIn(actor)
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is not correct.')

    server.on('POST /auth/login', () =>
      fail(429, 'too_many_requests', 'Wait.', {
        headers: { 'Retry-After': '840' },
      }),
    )
    await actor.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Try again in 14 minutes.'))
  })

  test('checks the fields before sending', async () => {
    const { server, user: actor } = openApp('/login', {}, { as: null })
    await actor.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter your password.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeInvalid()
    expect(server.calls('POST /auth/login')).toHaveLength(0)
  })

  test('refuses a regular user and lets them sign out', async () => {
    const { server, user: actor } = openApp('/', { 'POST /auth/logout': undefined }, { as: user() })
    expect(await screen.findByRole('heading', { name: /administrators only/ })).toBeInTheDocument()
    expect(server.calls('GET /overview')).toHaveLength(0)
    await actor.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', signInHeading)).toBeInTheDocument()
    expect(server.calls('POST /auth/logout')[0]?.headers.get('X-CSRF-Token')).toBe('csrf-1')
  })
})

describe('keeping the session', () => {
  test('restores it when the page loads', async () => {
    const { server } = openApp('/')
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument()
    expect(server.calls('POST /auth/refresh')).toHaveLength(1)
    expect(server.calls('POST /auth/refresh')[0]?.headers.get('X-CSRF-Token')).toBe('csrf-1')
  })

  test('waits when another tab is refreshing', async () => {
    let attempts = 0
    openApp('/', {
      'POST /auth/refresh': () => (++attempts === 1 ? fail(409, 'refresh_in_progress', 'Another tab.') : tokens()),
    })
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument()
    expect(attempts).toBe(2)
  })

  test('renews an expired token once for several requests, then repeats them', async () => {
    let refreshes = 0
    const needsNewToken = (answer: object) => (call: { headers: Headers }) =>
      call.headers.get('Authorization') === 'Bearer access-2' ? answer : fail(401, 'unauthenticated', 'Expired.')
    openApp('/audit-logs', {
      'POST /auth/refresh': () => ({
        ...tokens(),
        access_token: `access-${++refreshes}`,
      }),
      'GET /overview': needsNewToken(overview()),
      'GET /audit-logs': needsNewToken(page([auditEntry({ actor_email: 'found@example.com' })])),
    })
    expect((await screen.findAllByText('found@example.com')).length).toBeGreaterThan(0)
    expect(refreshes).toBe(2)
  })

  test('goes to sign in with a notice when the session is over, and returns afterwards', async () => {
    const { server, router, user: actor } = openApp('/users?role=ADMIN', {
      'GET /users': page([user()]),
      'POST /auth/login': tokens(),
    })
    await screen.findByText('asha@example.com')

    const over = () => fail(401, 'session_ended', 'Your session has ended.')
    server.on('GET /users', over)
    server.on('POST /auth/refresh', over)
    await actor.type(screen.getByLabelText('Search users'), 'x{Enter}')
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()

    server.on('GET /users', page([user()]))
    await fillSignIn(actor)
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?role=ADMIN&search=x')
  })

  test('an unreachable backend does not sign anyone out', async () => {
    const { server, user: actor } = openApp('/', {
      'POST /auth/refresh': () => fail(503, 'database_unavailable', 'The database is not available.'),
    })
    expect(await screen.findByText('The database is not available.')).toBeInTheDocument()
    server.on('POST /auth/refresh', tokens())
    await actor.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument()
  })
})

describe('the shell', () => {
  test('lists the pages in the agreed order and opens them', async () => {
    const { user: actor } = openApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Overview',
      'AI Providers',
      'API Keys',
      'AI Models',
      'Model Routing',
      'Usage & Billing',
      'Plans & Prices',
      'Orders',
      'Customers',
      'Website',
      'Users',
      'System Configuration',
      'Audit Logs',
      'Settings',
    ])
    expect(NAVIGATION.flat()).toHaveLength(14)
    await actor.click(within(nav).getByRole('link', { name: 'AI Models' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'AI Models' })).toBeInTheDocument()
    expect(document.title).toBe('AI Models | Party')
  })

  test('changes the theme and saves it', async () => {
    const { server, user: actor } = openApp('/', {
      'PATCH /auth/me': (call) => ({
        ...tokens().user,
        ...(call.body as object),
      }),
    })
    await actor.click(await screen.findByRole('button', { name: /Account menu/ }))
    await actor.click(await screen.findByRole('menuitemradio', { name: 'Dark' }))
    expect(document.documentElement).toHaveClass('dark')
    await waitFor(() =>
      expect(server.calls('PATCH /auth/me')[0]?.body).toEqual({
        theme: 'DARK',
      }),
    )
    expect(localStorage.getItem('qa-theme')).toBe('DARK')
  })

  test('says so on every page while AI requests are off', async () => {
    openApp('/nowhere', { 'GET /overview': overview({ ai_enabled: false }) })
    expect(await screen.findByText('AI requests are turned off.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})
