import { screen, waitFor, within } from '@testing-library/react'
import { admin, fail, page, user } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const session = {
  id: 's1',
  ip_address: '10.0.0.5',
  user_agent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/143.0 Safari/537.36',
  created_at: '2026-12-20T06:00:00Z',
  last_seen_at: '2026-12-20T06:00:00Z',
  expires_at: '2027-01-20T06:00:00Z',
}
const detail = (changes = {}) => ({ ...user(changes), active_sessions: [session] })

test('lists users; search and filters go to the backend and stay in the URL', async () => {
  const { server, router, user: actor } = openApp('/users', { 'GET /users': page([user()], 60) })
  expect(await screen.findByRole('link', { name: 'Asha Rao' })).toHaveAttribute('href', '/users/user-1')
  expect(screen.getByText('1 to 25 of 60')).toBeInTheDocument()

  await actor.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() => expect(server.calls('GET /users').at(-1)?.query.offset).toBe('25'))

  await chooseOption(actor, screen.getByRole('combobox', { name: 'Role' }), 'Administrator')
  await actor.type(screen.getByLabelText('Search users'), 'asha')
  await waitFor(() =>
    expect(server.calls('GET /users').at(-1)?.query).toEqual({
      search: 'asha',
      role: 'ADMIN',
      limit: '25',
      offset: '0',
    }),
  )
  // Typing four letters is one search.
  expect(server.calls('GET /users').filter((call) => call.query.search)).toHaveLength(1)
  expect(router.state.location.search).toBe('?role=ADMIN&search=asha')

  server.on('GET /users', page([]))
  await chooseOption(actor, screen.getByRole('combobox', { name: 'Status' }), 'Deactivated')
  await actor.click(await screen.findByRole('button', { name: 'Clear filters' }))
  await waitFor(() => expect(router.state.location.search).toBe(''))
  expect(screen.getByLabelText('Search users')).toHaveValue('')
})

test('adds a user and puts a used email beside its field', async () => {
  const { server, user: actor } = openApp('/users', {
    'GET /users': page([user()]),
    'POST /users': () => fail(409, 'email_in_use', 'An account with this email already exists.'),
  })
  await actor.click(await screen.findByRole('button', { name: 'Add user' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Add user' }))
  await actor.type(dialog.getByLabelText('Name'), 'Ravi')
  await actor.type(dialog.getByLabelText('Email'), 'ravi@example.com')
  await actor.type(dialog.getByLabelText('Password'), 'short')
  await actor.click(dialog.getByRole('button', { name: 'Add user' }))
  expect(await dialog.findByText('Use at least 12 characters.')).toBeInTheDocument()

  await actor.type(dialog.getByLabelText('Password'), ' but longer')
  await actor.click(dialog.getByRole('button', { name: 'Add user' }))
  expect(await dialog.findByText('An account with this email already exists.')).toBeInTheDocument()
  expect(dialog.getByLabelText('Email')).toBeInvalid()

  server.on('POST /users', user({ full_name: 'Ravi' }))
  await actor.click(dialog.getByRole('button', { name: 'Add user' }))
  expect(await screen.findByText('Added Ravi')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(server.calls('POST /users').at(-1)?.body).toEqual({
    full_name: 'Ravi',
    email: 'ravi@example.com',
    password: 'short but longer',
    role: 'USER',
  })
})

test('deactivates only after confirmation, and shows a refusal in the dialog', async () => {
  const { server, user: actor } = openApp('/users/user-1', {
    'GET /users/user-1': detail(),
    'POST /users/user-1/deactivate': () => fail(403, 'forbidden', 'Not allowed.'),
  })
  expect(await screen.findByText('Chrome on Windows')).toBeInTheDocument()
  await actor.click(screen.getByRole('button', { name: 'Deactivate' }))
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Deactivate Asha Rao?' }))
  expect(server.calls('POST /users/user-1/deactivate')).toHaveLength(0)

  await actor.click(dialog.getByRole('button', { name: 'Deactivate' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('Not allowed.')

  server.on('POST /users/user-1/deactivate', user({ status: 'DISABLED' }))
  server.on('GET /users/user-1', { ...detail({ status: 'DISABLED' }), active_sessions: [] })
  await actor.click(dialog.getByRole('button', { name: 'Deactivate' }))
  expect(await screen.findByRole('button', { name: 'Activate' })).toBeInTheDocument()
  expect(screen.getByText('Not signed in anywhere')).toBeInTheDocument()
})

test('sets a new password for somebody who forgot theirs', async () => {
  const { server, user: actor } = openApp('/users/user-1', {
    'GET /users/user-1': detail(),
    'PUT /users/user-1/password': undefined,
  })
  await actor.click(await screen.findByRole('button', { name: 'New password' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Set a new password for Asha Rao' }))
  await actor.type(dialog.getByLabelText('New password'), 'short')
  await actor.click(dialog.getByRole('button', { name: 'Set new password' }))
  expect(await dialog.findByText('Use at least 12 characters.')).toBeInTheDocument()
  expect(server.calls('PUT /users/user-1/password')).toHaveLength(0)
  await actor.type(dialog.getByLabelText('New password'), ' but longer')
  await actor.click(dialog.getByRole('button', { name: 'Set new password' }))
  expect(await screen.findByText('Set a new password for Asha Rao')).toBeInTheDocument()
  expect(server.calls('PUT /users/user-1/password')[0]!.body).toEqual({ password: 'short but longer' })
})

test('changes a role', async () => {
  const { server, user: actor } = openApp('/users/user-1', {
    'GET /users/user-1': detail(),
    'PUT /users/user-1/role': user({ role: 'ADMIN' }),
  })
  await actor.click(await screen.findByRole('button', { name: 'Change role' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByRole('button', { name: 'Change role' })).toBeDisabled()
  await actor.click(dialog.getByRole('radio', { name: /^Administrator/ }))
  await actor.click(dialog.getByRole('button', { name: 'Change role' }))
  expect(await screen.findByText('Asha Rao is now an administrator')).toBeInTheDocument()
  expect(server.calls('PUT /users/user-1/role')[0]?.body).toEqual({ role: 'ADMIN' })
})

test('offers only what the signed-in role may do', async () => {
  const me = admin({ role: 'ADMIN' })
  const { router } = openApp(
    '/users/user-1',
    {
      'GET /users/user-1': detail(),
      'GET /users/boss': detail({ id: 'boss', full_name: 'Boss', role: 'SUPER_ADMIN' }),
      'GET /users/admin-1': { ...me, active_sessions: [] },
    },
    { as: me },
  )
  expect(await screen.findByRole('button', { name: 'Deactivate' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Change role' })).not.toBeInTheDocument()

  await router.navigate('/users/boss')
  expect(await screen.findByText(/Only a super administrator/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()

  await router.navigate('/users/admin-1')
  expect(await screen.findByText(/This is your own account/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()
})
