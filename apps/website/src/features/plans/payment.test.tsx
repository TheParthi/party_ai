import { act, screen, waitFor, within } from '@testing-library/react'
import { fail, type Routes } from '@/test/mock-api'
import { fakeRazorpay, PROOF } from '@/test/razorpay'
import { openSite } from '@/test/render-app'
import { access, account, order, plan, site, user } from '@/test/samples'

const START = 'POST /account/orders/order-1/payment'
const VERIFY = 'POST /account/orders/order-1/payment/verify'
const CHECK = 'POST /account/orders/order-1/payment/check'

const paid = order({ status: 'PAID', razorpay_payment_id: 'pay_1' })
const running = account({
  access: [
    access({ source: 'PAID', plan_name: 'Pro', renews_at: null, ends_at: '2027-01-23T06:00:00Z' }),
    access({ product: 'DESKTOP' }),
  ],
  orders: [paid],
})

const open = (path: string, routes: Routes = {}, mode: 'LIVE' | 'TEST' = 'LIVE') =>
  openSite(
    path,
    {
      'GET /public/site': site({ online_payment: mode }),
      'POST /account/orders': order(),
      [START]: { order_id: 'order_1', amount: 19900, currency: 'INR', key_id: 'rzp_live_1' },
      [VERIFY]: paid,
      ...routes,
    },
    user(),
  )
const pressPay = async (actor: ReturnType<typeof openSite>['actor']) =>
  actor.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Pay ₹199' }))

test('a plan is paid in the window of Razorpay, and then it runs', async () => {
  const razorpay = fakeRazorpay()
  const { server, actor } = open('/pricing?plan=plan-pro')
  expect(await screen.findByRole('dialog', { name: 'Pro for the browser extension' })).toBeVisible()
  await pressPay(actor)

  const { options, pay } = await razorpay()
  expect(options).toMatchObject({ key: 'rzp_live_1', order_id: 'order_1', amount: 19900 })
  expect(options.prefill).toEqual({ name: 'Asha Rao', email: 'asha@example.com' })
  // Our own dialog would keep the keyboard and the mouse away from the window.
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  server.on('GET /account', running)
  pay()
  const result = await screen.findByRole('dialog', { name: 'Pro is running' })
  expect(within(result).getByText(/You have it until 23 Jan 2027/)).toBeVisible()
  expect(within(result).getByText('pay_1')).toBeVisible()
  expect(within(result).getByRole('link', { name: 'Go to your account' })).toHaveAttribute('href', '/account')
  expect(server.calls(VERIFY).map(({ body }) => body)).toEqual([PROOF])
})

test('whoever closes the window can go on with the same order', async () => {
  const razorpay = fakeRazorpay()
  const { server, actor } = open('/pricing?plan=plan-pro')
  await pressPay(actor)
  ;(await razorpay()).close()
  expect(await screen.findByRole('dialog', { name: 'You have not paid yet' })).toBeVisible()
  expect(server.calls(VERIFY)).toHaveLength(0)
  await pressPay(actor)
  await razorpay(2)
  expect(server.calls('POST /account/orders')).toHaveLength(1)
})

test('a payment that the bank refuses says why', async () => {
  const razorpay = fakeRazorpay()
  const { actor } = open('/pricing?plan=plan-pro')
  await pressPay(actor)
  const { fail: refuse, close } = await razorpay()
  refuse('Your bank declined it.')
  close()
  const result = await screen.findByRole('dialog', { name: 'The payment did not go through' })
  expect(within(result).getByText('Your bank declined it.')).toBeVisible()
})

test('a report that Razorpay did not sign starts nothing and gives the number for the support', async () => {
  const razorpay = fakeRazorpay()
  const { actor } = open('/pricing?plan=plan-pro', {
    [VERIFY]: () => fail(400, 'payment_not_valid', 'This payment could not be confirmed.'),
  })
  await pressPay(actor)
  ;(await razorpay()).pay()
  const result = await screen.findByRole('dialog', { name: 'This payment could not be confirmed' })
  expect(within(result).getByText('pay_1')).toBeVisible()
  expect(within(result).getByRole('link', { name: 'help@party.example' })).toBeVisible()
  expect(within(result).queryByRole('button', { name: /Pay/ })).not.toBeInTheDocument()
})

test('when the connection breaks after paying, nobody is asked to pay again, and the plan still starts', async () => {
  const razorpay = fakeRazorpay()
  let arrived = false
  const { server, actor } = open('/pricing?plan=plan-pro', {
    [VERIFY]: () => fail(502, 'error', 'Bad gateway'),
    [CHECK]: () => (arrived ? paid : order()),
  })
  await pressPay(actor)
  ;(await razorpay()).pay()
  const result = await screen.findByRole('dialog', { name: 'Your payment is on its way' })
  expect(within(result).getByText(/do not pay again/)).toBeVisible()
  arrived = true
  expect(await screen.findByRole('dialog', { name: 'Pro is running' }, { timeout: 9_000 })).toBeVisible()
  expect(server.calls(CHECK)).toHaveLength(2)
})

test('a result does not come back to somebody who has closed it', async () => {
  const razorpay = fakeRazorpay()
  let answer!: (value: Response) => void
  const { server, actor } = open('/account', {
    'GET /account': account({ orders: [order()] }),
    [VERIFY]: () => new Promise<Response>((resolve) => (answer = resolve)),
  })
  await actor.click((await screen.findAllByRole('button', { name: 'Pay ₹199' }))[0]!)
  ;(await razorpay()).pay()
  expect(await screen.findByRole('dialog', { name: 'Checking your payment' })).toBeVisible()
  await actor.click(screen.getByRole('button', { name: 'Close' }))
  server.on('GET /account', running)
  await act(async () => answer(Response.json(paid)))
  expect(await screen.findByRole('heading', { level: 1, name: /Nothing used yet|Pro runs until/ })).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('a window that is blocked says so, and can be tried again', async () => {
  const { actor } = open('/pricing?plan=plan-pro')
  await pressPay(actor)
  const script = await waitFor(() =>
    document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]')!,
  )
  act(() => void script.dispatchEvent(new Event('error')))
  expect(await screen.findByText(/could not be loaded/)).toBeVisible()
  expect(document.querySelector('script[src*=razorpay]')).toBeNull()
  const razorpay = fakeRazorpay()
  await pressPay(actor)
  await razorpay()
})

test('a price that has changed since is shown before anybody pays it', async () => {
  const razorpay = fakeRazorpay()
  const { server, actor } = open('/pricing?plan=plan-pro', { 'POST /account/orders': order({ price: '249.00' }) })
  await screen.findByRole('dialog', { name: 'Pro for the browser extension' })
  server.on('GET /public/site', site({ online_payment: 'LIVE', extension: { plans: [plan({ price: '249.00' })] } }))
  await pressPay(actor)
  expect(await screen.findByText(/has just been changed/)).toBeVisible()
  expect(server.calls(START)).toHaveLength(0)
  await actor.click(await screen.findByRole('button', { name: 'Pay ₹249' }))
  await razorpay()
})

test('somebody who has paid already is not charged twice', async () => {
  fakeRazorpay()
  const { server, actor } = open('/pricing?plan=plan-pro', {
    [START]: () => fail(409, 'order_settled', 'This order is settled already.'),
  })
  await screen.findByRole('dialog')
  server.on('GET /account', running)
  await pressPay(actor)
  expect(await screen.findByRole('dialog', { name: 'Pro is running' })).toBeVisible()
})

test('Razorpay out of order: nothing was charged, and the button works again', async () => {
  fakeRazorpay()
  const { actor } = open('/pricing?plan=plan-pro', {
    [START]: () => fail(500, 'payment_unavailable', 'Razorpay does not answer as expected at the moment.'),
  })
  await pressPay(actor)
  expect(await screen.findByText(/Nothing was charged/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Pay ₹199' })).toBeEnabled()
})

test('the account pays an order that waits, and then shows the plan and the number of the payment', async () => {
  const razorpay = fakeRazorpay()
  const { server, actor } = open('/account', { 'GET /account': account({ orders: [order()] }) })
  expect(await screen.findByRole('heading', { level: 1, name: /Pro order waits/ })).toBeVisible()
  expect(screen.queryByText(/Pay to party@bank/)).not.toBeInTheDocument()
  expect(server.calls(CHECK)).toHaveLength(0)
  await actor.click(screen.getAllByRole('button', { name: 'Pay ₹199' })[0]!)
  const { pay } = await razorpay()
  server.on('GET /account', running)
  pay()
  await actor.click(
    within(await screen.findByRole('dialog', { name: 'Pro is running' })).getByRole('button', { name: 'Done' }),
  )
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(within(screen.getByRole('region', { name: 'Orders' })).getByText('pay_1')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument()
})

test('a payment that was made while the page was closed is found when the account opens', async () => {
  const { server } = open('/account', {
    'GET /account': account({ orders: [order({ payment_started_at: '2026-12-23T06:01:00Z' })] }),
    [CHECK]: () => {
      server.on('GET /account', running)
      return paid
    },
  })
  expect(await screen.findByText('Pro plan')).toBeVisible()
  expect(screen.getByText('Paid')).toBeVisible()
})

test.each([
  ['TEST', 1],
  ['LIVE', 0],
] as const)('%s: the note about test payments', async (mode, times) => {
  open('/pricing?plan=plan-pro', {}, mode)
  await screen.findByRole('dialog', { name: 'Pro for the browser extension' })
  expect(screen.queryAllByText(/no real money is taken/)).toHaveLength(times)
})

test('prices and help say how to pay here', async () => {
  open('/pricing')
  expect(await screen.findByText(/We never get your card number/)).toBeVisible()
  expect(screen.queryByText(/A person switches it on/)).not.toBeInTheDocument()
})
