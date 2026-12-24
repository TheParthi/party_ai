import { screen, waitFor, within } from '@testing-library/react'
import { auditEntry, page } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'
import { describeDetails } from './actions'

test('lists readable entries, opens details and filters', async () => {
  const { server, router, user: actor } = openApp('/audit-logs', {
    'GET /audit-logs': page([
      auditEntry({ id: 'a', outcome: 'FAILURE', details: { reason: 'invalid_credentials' } }),
      auditEntry({
        id: 'b',
        action: 'user.role_changed',
        resource_type: 'user',
        resource_id: 'user-1',
        details: { from: 'USER', to: 'ADMIN' },
      }),
    ]),
  })
  expect(await screen.findByText('Failed to sign in')).toBeInTheDocument()
  await actor.click(screen.getByRole('button', { name: /^Details of Changed role/ }))
  expect(screen.getByText('User to Admin')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open user' })).toHaveAttribute('href', '/users/user-1')

  server.on('GET /audit-logs', page([]))
  await chooseOption(actor, screen.getByRole('combobox', { name: 'Result' }), 'Failed')
  expect(await screen.findByText('No entry matches these filters')).toBeInTheDocument()
  await waitFor(() => expect(server.calls('GET /audit-logs').at(-1)?.query.outcome).toBe('FAILURE'))
  expect(router.state.location.search).toBe('?outcome=FAILURE')
})

test('somebody who has deleted their account is not named, and has no page', async () => {
  const gone = { actor_id: 'user-1', actor_email: null, resource_type: 'user', resource_id: 'user-1' }
  const { user: actor } = openApp('/audit-logs', {
    'GET /audit-logs': page([
      auditEntry({ id: 'a', action: 'user.deleted', ...gone }),
      auditEntry({ id: 'b', action: 'auth.password_link', actor_id: null, actor_email: null }),
    ]),
  })
  await actor.click(await screen.findByRole('button', { name: /^Details of Deleted their account/ }))
  expect(screen.getAllByText('Deleted account')).not.toHaveLength(0)
  expect(screen.queryByRole('link', { name: 'Open user' })).not.toBeInTheDocument()
  expect(screen.getByText('Sent a link to a new password')).toBeInTheDocument()
  expect(screen.getAllByText('System')).not.toHaveLength(0)
})

test('a day range covers the whole last day', async () => {
  const { server } = openApp('/audit-logs?from=2026-12-01&to=2026-12-02', { 'GET /audit-logs': page([]) })
  await screen.findByText('No entry matches these filters')
  const query = server.calls('GET /audit-logs')[0]!.query
  expect(new Date(query.since!)).toEqual(new Date(2026, 11, 1))
  expect(new Date(query.until!)).toEqual(new Date(2026, 11, 3))
  expect(within(document.body).getByLabelText('To date')).toHaveValue('2026-12-02')
})

test('describes changed settings', () => {
  expect(describeDetails({ changes: { usage_period_days: { from: 30, to: 7 } }, count: 2 })).toEqual([
    { label: 'Usage period days', value: '30 to 7' },
    { label: 'Count', value: '2' },
  ])
})
