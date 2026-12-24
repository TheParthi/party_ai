import { screen, waitFor, within } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { access, account, freePlan, order, plan, site, user } from '@/test/samples'

const pricesOf = (name: string) => screen.findByRole('region', { name: `Prices of the ${name}` })

test('each product has its own prices, as the backend gives them', async () => {
  openSite('/pricing')
  const extension = await pricesOf('Browser extension')
  expect(await within(extension).findByText('₹199')).toBeVisible()
  expect(within(extension).getByText('for 30 days')).toBeVisible()
  expect(within(extension).getByText('1,500')).toBeVisible()
  expect(within(extension).getByText('hours of listening')).toBeVisible()
  expect(within(await pricesOf('Windows app')).getByText('₹499')).toBeVisible()
})

test('a plan without limits says so', async () => {
  const unlimited = plan({ text_limit: null, image_limit: null, audio_minutes: null })
  openSite('/pricing', { 'GET /public/site': site({ extension: { plans: [unlimited] } }) })
  const extension = await pricesOf('Browser extension')
  expect(await within(extension).findAllByText('No limit')).toHaveLength(3)
})

test('a product that is free for everybody shows no plans', async () => {
  openSite('/pricing', { 'GET /public/site': site({ desktop: { free_for_all: true } }) })
  const app = await pricesOf('Windows app')
  expect(await within(app).findByText('Free for everybody')).toBeVisible()
  expect(within(app).queryByText('₹499')).not.toBeInTheDocument()
})

test('without a plan to buy, Free is the whole offer', async () => {
  openSite('/pricing', { 'GET /public/site': site({ extension: { plans: [freePlan()] } }) })
  const extension = await pricesOf('Browser extension')
  expect(await within(extension).findByText(/nothing to buy here/)).toBeVisible()
})

test('prices that cannot be loaded can be asked for again', async () => {
  const { server, actor } = openSite('/pricing', {
    'GET /public/site': () => fail(503, 'unavailable', 'Database is down'),
  })
  expect(await screen.findByText('The prices could not be loaded')).toBeVisible()
  expect(screen.queryByText(/Database/)).not.toBeInTheDocument()
  server.on('GET /public/site', site())
  await actor.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('₹199')).toBeVisible()
})

test('an old sign-in that turns out to have ended does not take the prices away', async () => {
  const gate = () => {
    let open!: () => void
    return { opened: new Promise<void>((resolve) => (open = resolve)), open }
  }
  const pricesAsked = gate()
  const sessionEnded = gate()
  const { server } = openSite(
    '/pricing',
    {
      'POST /auth/refresh': async () => {
        await pricesAsked.opened
        return fail(401, 'session_expired', 'Sign in again.')
      },
      'GET /public/site': async () => {
        pricesAsked.open()
        await sessionEnded.opened
        return site()
      },
    },
    user(),
  )
  expect(await screen.findByRole('link', { name: 'Sign in' })).toBeVisible()
  sessionEnded.open()
  expect(await screen.findByText('₹199')).toBeVisible()
  expect(server.calls('GET /public/site')).toHaveLength(1)
})

test('a visitor signs up first and keeps the chosen plan', async () => {
  openSite('/pricing')
  const choose = await screen.findAllByRole('link', { name: 'Choose Pro' })
  expect(choose[0]).toHaveAttribute('href', '/signup?next=%2Fpricing%3Fplan%3Dplan-pro')
})

test('somebody who is signed in orders and then sees how to pay', async () => {
  const { server, router, actor } = openSite('/pricing', { 'POST /account/orders': order() }, user())
  await actor.click((await screen.findAllByRole('button', { name: 'Choose Pro' }))[0]!)
  const dialog = await screen.findByRole('dialog', { name: 'Order Pro for the browser extension?' })
  expect(router.state.location.search).toBe('?plan=plan-pro')
  await actor.click(within(dialog).getByRole('button', { name: 'Place the order' }))
  expect(await screen.findByRole('dialog', { name: 'Your order is placed' })).toBeVisible()
  expect(screen.getByText(/Pay to party@bank/)).toBeVisible()
  expect(server.calls('POST /account/orders')).toHaveLength(1)
  expect(server.calls('POST /account/orders')[0]!.body).toEqual({ plan_id: 'plan-pro' })
})

test.each([
  ['plan-pro', 'It runs in Chrome and Edge on a computer, not on a phone.'],
  ['desk-pro', 'It runs on a computer with Windows 10 or 11, not on a phone.'],
])('before anybody orders %s, it says where the product runs', async (id, needs) => {
  openSite(`/pricing?plan=${id}`, {}, user())
  expect(within(await screen.findByRole('dialog')).getByText(needs)).toBeVisible()
})

test('an order that is refused says why and can be repeated', async () => {
  const routes = { 'POST /account/orders': () => fail(409, 'not_for_sale', 'This plan is not for sale any more.') }
  const { actor } = openSite('/pricing?plan=plan-pro', routes, user())
  await actor.click(await screen.findByRole('button', { name: 'Place the order' }))
  expect(await screen.findByText('This plan is not for sale any more.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Place the order' })).toBeEnabled()
})

test('"Not now" closes the order and leaves the prices', async () => {
  const { router, actor } = openSite('/pricing?plan=plan-pro', {}, user())
  await actor.click(await screen.findByRole('button', { name: 'Not now' }))
  await waitFor(() => expect(router.state.location.search).toBe(''))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('the plan that runs is marked, and ordering it again says when it goes on', async () => {
  const mine = access({ source: 'PAID', plan_name: 'Pro', renews_at: null, ends_at: '2027-01-20T06:00:00Z' })
  const { actor } = openSite('/pricing', { 'GET /account': account({ access: [mine] }) }, user())
  expect(await screen.findByText('Your plan')).toBeVisible()
  await actor.click(screen.getByRole('button', { name: 'Order Pro again' }))
  expect(await screen.findByText(/The new period starts after that/)).toBeVisible()
})
