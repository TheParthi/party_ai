import { screen, waitFor, within } from '@testing-library/react'
import type { Schema } from '@quickassist/shared-types'
import { fail, settings } from '@/test/mock-api'
import { openApp } from '@/test/render-app'

const mail = (changes: Partial<Schema<'MailStatus'>> = {}): Schema<'MailStatus'> => ({
  is_set_up: false,
  sender: '',
  problem: null,
  ...changes,
})
const site: Partial<Schema<'PublicSite'>> = { website_url: 'https://party.example' }
const OWNER = {
  business_name: 'Asha Rao Software',
  business_address: '12 Example Street\nChennai 600001',
  support_email: 'help@example.com',
  support_phone: '+91 90000 00000',
  complaints_person: 'Asha Rao',
}
const routes = { 'GET /settings': settings(), 'GET /mail/status': mail(), 'GET /public/site': site }

test('it says what visitors look for in vain, until it is entered', async () => {
  const { server, user: actor } = openApp('/website', { ...routes, 'PATCH /settings': settings(OWNER) })
  expect(
    await screen.findByText(
      'Your website still has to do without your name, your postal address, an email address, a phone number and somebody who takes complaints.',
    ),
  ).toBeInTheDocument()
  await actor.type(screen.getByRole('textbox', { name: /^Your name/ }), ` ${OWNER.business_name} `)
  await actor.type(screen.getByRole('textbox', { name: 'Postal address' }), OWNER.business_address)
  await actor.type(screen.getByRole('textbox', { name: 'Email address for questions' }), OWNER.support_email)
  await actor.type(screen.getByRole('textbox', { name: 'Phone number' }), OWNER.support_phone)
  await actor.type(screen.getByRole('textbox', { name: 'Who takes complaints' }), OWNER.complaints_person)
  await actor.click(screen.getByRole('button', { name: 'Save who runs Party' }))
  expect(await screen.findByText('Saved. The website shows it now.')).toBeInTheDocument()
  expect(server.calls('PATCH /settings')[0]?.body).toEqual(OWNER)
  await waitFor(() => expect(screen.queryByText(/still has to do without/)).not.toBeInTheDocument())
})

test('an address and a number that nobody can reach are refused', async () => {
  const { server, user: actor } = openApp('/website', routes)
  await actor.type(await screen.findByRole('textbox', { name: 'Email address for questions' }), 'help')
  await actor.type(screen.getByRole('textbox', { name: 'Phone number' }), 'call me')
  await actor.click(screen.getByRole('button', { name: 'Save who runs Party' }))
  expect(await screen.findByText('Enter an email address, such as help@example.com.')).toBeInTheDocument()
  expect(screen.getByText('Enter a phone number, such as +91 90000 00000.')).toBeInTheDocument()
  expect(server.calls('PATCH /settings')).toHaveLength(0)
})

test('the days to ask for a refund have limits', async () => {
  const { server, user: actor } = openApp('/website', { ...routes, 'PATCH /settings': settings({ refund_days: 14 }) })
  const days = await screen.findByRole('textbox', { name: 'Days to ask for a refund' })
  expect(days).toHaveValue('7')
  await actor.clear(days)
  await actor.type(days, '0')
  await actor.click(screen.getByRole('button', { name: 'Save refunds' }))
  expect(await screen.findByText('Enter a whole number from 1 to 90.')).toBeInTheDocument()
  await actor.clear(days)
  await actor.type(days, '14')
  await actor.click(screen.getByRole('button', { name: 'Save refunds' }))
  await waitFor(() => expect(server.calls('PATCH /settings')[0]?.body).toEqual({ refund_days: 14 }))
})

const READY = { is_set_up: true, sender: 'help@example.com' }
test.each([
  [mail(), 'Not set up', false],
  [mail(READY), 'Ready', false],
  [mail({ ...READY, problem: 'REFUSED' }), 'The mail server refuses Party', true],
  [mail({ ...READY, problem: 'NOT_REACHED' }), 'The mail server does not answer', true],
])('emails %#: %s', async (status, title, canRetry) => {
  openApp('/website', { ...routes, 'GET /mail/status': status })
  const section = await screen.findByRole('region', { name: 'Emails' })
  expect(await within(section).findByText(title)).toBeInTheDocument()
  expect(within(section).queryAllByRole('button', { name: 'Ask the mail server again' })).toHaveLength(canRetry ? 1 : 0)
})

test('the pages that speak for the owner open on the website', async () => {
  const { server, user: actor } = openApp('/website', {
    ...routes,
    'GET /public/site': () => fail(404, 'not_found', 'Nothing here.'),
  })
  const section = await screen.findByRole('region', { name: 'Pages in your name' })
  await within(section).findByText('The address of the website could not be loaded')
  server.on('GET /public/site', site)
  await actor.click(within(section).getByRole('button', { name: 'Try again' }))
  expect(await within(section).findByRole('link', { name: /^Terms/ })).toHaveAttribute(
    'href',
    'https://party.example/terms',
  )
  expect(within(section).getAllByRole('link')).toHaveLength(5)
})

test('the overview leads to what is missing', async () => {
  const { router, user: actor } = openApp('/', routes)
  expect(await screen.findByText('5 missing')).toBeInTheDocument()
  await actor.click(screen.getByRole('link', { name: 'Enter who runs Party' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/website'))
})
