import { screen, waitFor, within } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { access, account, order, user } from '@/test/samples'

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

describe('deleting the account', () => {
  const ask = async (actor: ReturnType<typeof openSite>['actor']) => {
    await actor.click(await screen.findByRole('button', { name: 'Delete my account' }))
    return within(await screen.findByRole('dialog', { name: 'Delete your account?' }))
  }

  test('asks for the password, and then nobody is signed in any more', async () => {
    const wrong = 'The password is not correct.'
    const { server, router, actor } = openSite(
      '/account/settings',
      { 'POST /auth/delete-account': () => fail(400, 'wrong_password', wrong) },
      user(),
    )
    const dialog = await ask(actor)
    await actor.click(dialog.getByRole('button', { name: 'Delete my account' }))
    expect(await dialog.findByText('Enter your password.')).toBeVisible()
    expect(server.calls('POST /auth/delete-account')).toHaveLength(0)

    await actor.type(dialog.getByLabelText('Your password'), 'not it')
    await actor.click(dialog.getByRole('button', { name: 'Delete my account' }))
    await waitFor(() => expect(dialog.getByLabelText('Your password')).toHaveAccessibleDescription(wrong))
    expect(router.state.location.pathname).toBe('/account/settings')

    server.on('POST /auth/delete-account', undefined)
    await actor.clear(dialog.getByLabelText('Your password'))
    await actor.type(dialog.getByLabelText('Your password'), 'four words are fine')
    await actor.click(dialog.getByRole('button', { name: 'Delete my account' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Is my account gone?' })).toBeVisible()
    expect(server.calls('POST /auth/delete-account').at(-1)!.body).toEqual({ password: 'four words are fine' })
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/deleted')
    expect(server.calls('POST /auth/logout')).toHaveLength(0)
  })

  test('says which plan ends with it, and to wait for a payment', async () => {
    const paid = access({ source: 'PAID', plan_name: 'Pro', renews_at: null, ends_at: '2027-01-20T06:00:00Z' })
    const paying = order({ payment_started_at: '2026-12-24T06:00:00Z' })
    const { actor } = openSite(
      '/account/settings',
      { 'GET /account': account({ access: [paid], orders: [paying] }) },
      user(),
    )
    const dialog = await ask(actor)
    expect(await dialog.findByText(/Pro for the browser extension runs until 20 January. It ends now/)).toBeVisible()
    expect(
      dialog.getByText(/If you have already paid, wait until the plan runs, then delete the account/),
    ).toBeVisible()
    await actor.click(dialog.getByRole('button', { name: 'Keep it' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('is not offered to an administrator', async () => {
    openSite('/account/settings', {}, user({ role: 'ADMIN' }))
    expect(await screen.findByText(/This is the account of an administrator/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Delete my account' })).not.toBeInTheDocument()
  })
})

describe('somebody who signs in with Google and has no password', () => {
  const withGoogle = user({ has_password: false })
  const late = () => fail(403, 'sign_in_again', 'Sign in with Google again first.')

  test('can set one', async () => {
    const { server, actor } = openSite('/account/settings', { 'POST /auth/change-password': undefined }, withGoogle)
    await actor.type(await screen.findByLabelText('New password'), 'four words are fine')
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument()
    await actor.click(screen.getByRole('button', { name: 'Set password' }))
    expect(await screen.findByText('Password set')).toBeVisible()
    expect(server.calls('POST /auth/change-password')[0]!.body).toEqual({ new_password: 'four words are fine' })
    expect(screen.getByLabelText('Current password')).toBeVisible()
  })

  test('signs in once more when the last time was too long ago', async () => {
    const { actor } = openSite('/account/settings', { 'POST /auth/change-password': late }, withGoogle)
    await actor.type(await screen.findByLabelText('New password'), 'four words are fine')
    await actor.click(screen.getByRole('button', { name: 'Set password' }))
    const link = await screen.findByRole('link', { name: 'Continue with Google' })
    expect(link).toHaveAttribute('href', '/api/v1/auth/google?next=%2Faccount%2Fsettings')
  })

  test('deletes the account without a password', async () => {
    const { server, router, actor } = openSite('/account/settings', { 'POST /auth/delete-account': late }, withGoogle)
    await actor.click(await screen.findByRole('button', { name: 'Delete my account' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete your account?' }))
    expect(dialog.queryByLabelText('Your password')).not.toBeInTheDocument()
    await actor.click(dialog.getByRole('button', { name: 'Delete my account' }))
    expect(await dialog.findByRole('link', { name: 'Continue with Google' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/account/settings')
    expect(server.calls('POST /auth/delete-account')[0]!.body).toEqual({})
  })
})
