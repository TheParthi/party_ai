import { screen, waitFor } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { user } from '@/test/samples'

test('the name can be changed', async () => {
  const { server, actor } = openSite('/account/settings', { 'PATCH /auth/me': user({ full_name: 'Asha R' }) }, user())
  const name = await screen.findByLabelText('Name')
  expect(screen.getByRole('button', { name: 'Save name' })).toBeDisabled()
  await actor.clear(name)
  await actor.type(name, 'Asha R')
  await actor.click(screen.getByRole('button', { name: 'Save name' }))
  expect(await screen.findByText('Name saved')).toBeVisible()
  expect(server.calls('PATCH /auth/me')[0]!.body).toEqual({ full_name: 'Asha R' })
})

test('a wrong current password is said at its field', async () => {
  const wrong = 'This is not your password.'
  const { server, actor } = openSite(
    '/account/settings',
    { 'POST /auth/change-password': () => fail(400, 'wrong_password', wrong) },
    user(),
  )
  await actor.type(await screen.findByLabelText('Current password'), 'something')
  await actor.type(screen.getByLabelText('New password'), 'four words are fine')
  await actor.click(screen.getByRole('button', { name: 'Change password' }))
  await waitFor(() => expect(screen.getByLabelText('Current password')).toHaveAccessibleDescription(wrong))
  server.on('POST /auth/change-password', undefined)
  await actor.click(screen.getByRole('button', { name: 'Change password' }))
  expect(await screen.findByText('Password changed')).toBeVisible()
  expect(screen.getByLabelText('New password')).toHaveValue('')
})

test('signing out leads to the first page', async () => {
  const { router, actor } = openSite('/account/settings', { 'POST /auth/logout': undefined }, user())
  await screen.findByLabelText('Name')
  await actor.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!)
  await waitFor(() => expect(router.state.location.pathname).toBe('/'))
})
