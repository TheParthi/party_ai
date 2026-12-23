import { screen, waitFor } from '@testing-library/react'
import { admin, fail } from '@/test/mock-api'
import { openApp } from '@/test/render-app'

const settings = { timezone: 'Asia/Kolkata', currency: 'INR', usage_period_days: 30 }

test('saves system settings and shows a refused value beside its field', async () => {
  const { server, user: actor } = openApp('/settings', {
    'GET /settings': settings,
    'PATCH /settings': () =>
      fail(422, 'invalid_input', 'Some settings are not valid.', {
        details: [{ field: 'timezone', message: 'Value error, Choose a timezone from the IANA list' }],
      }),
  })
  const timezone = await screen.findByRole('combobox', { name: 'Timezone' })
  expect(timezone).toHaveValue('Asia/Kolkata')
  await actor.click(timezone)
  await actor.keyboard('singapore')
  await actor.click(await screen.findByRole('option', { name: /Singapore/ }))
  await actor.click(screen.getByRole('button', { name: 'Save system settings' }))
  expect(await screen.findByText('Choose a timezone from the IANA list.')).toBeInTheDocument()
  expect(timezone).toBeInvalid()

  server.on('PATCH /settings', { ...settings, timezone: 'Asia/Singapore' })
  await actor.click(screen.getByRole('button', { name: 'Save system settings' }))
  expect(await screen.findByText('System settings saved')).toBeInTheDocument()
  expect(server.calls('PATCH /settings').at(-1)?.body).toEqual({ timezone: 'Asia/Singapore', usage_period_days: 30 })
})

test('an empty number is a mistake, not zero', async () => {
  const { server, user: actor } = openApp('/settings', { 'GET /settings': settings })
  await actor.clear(await screen.findByLabelText('Usage period'))
  await actor.click(screen.getByRole('button', { name: 'Save system settings' }))
  expect(await screen.findByText('Enter a whole number of days from 1 to 366.')).toBeInTheDocument()
  expect(server.calls('PATCH /settings')).toHaveLength(0)
})

test('saves the name and reports a wrong current password', async () => {
  const { user: actor } = openApp('/settings', {
    'GET /settings': settings,
    'PATCH /auth/me': admin({ full_name: 'New Name' }),
    'POST /auth/change-password': () => fail(400, 'wrong_password', 'The current password is not correct.'),
  })
  const name = await screen.findByLabelText('Name')
  await actor.clear(name)
  await actor.type(name, 'New Name')
  await actor.click(screen.getByRole('button', { name: 'Save name' }))
  await waitFor(() => expect(screen.getByRole('button', { name: /Account menu/ })).toHaveTextContent('New Name'))

  await actor.type(screen.getByLabelText('Current password'), 'old')
  await actor.type(screen.getByLabelText('New password'), 'a much longer one')
  await actor.click(screen.getByRole('button', { name: 'Change password' }))
  expect(await screen.findByText('The current password is not correct.')).toBeInTheDocument()
})

test('goes back to the old theme when saving fails', async () => {
  const { user } = openApp('/settings', { 'GET /settings': settings, 'PATCH /auth/me': () => fail(500, 'internal_error', 'Something went wrong.') })
  await user.click(await screen.findByRole('radio', { name: 'Dark' }))
  expect(await screen.findByText('The theme could not be saved. Try again.')).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: 'Same as device' })).toBeChecked()
})
