import { screen, waitFor, within } from '@testing-library/react'
import type { Schema } from '@quickassist/shared-types'
import { fail, page, settings, user } from '@/test/mock-api'
import { chooseOption, openApp } from '@/test/render-app'

const plan = (changes: Partial<Schema<'PlanDetail'>> = {}): Schema<'PlanDetail'> => ({
  id: 'plan-free',
  product: 'EXTENSION',
  name: 'Free',
  description: '',
  is_free: true,
  is_public: true,
  is_recommended: false,
  price: '0.00',
  period_days: 30,
  text_limit: 20,
  image_limit: 5,
  audio_minutes: 15,
  position: 0,
  active_subscriptions: 0,
  ...changes,
})
const pro = (changes: Partial<Schema<'PlanDetail'>> = {}) =>
  plan({ id: 'plan-pro', name: 'Pro', is_free: false, is_public: false, price: '199.00', text_limit: null, position: 1, ...changes })

const access = (changes: Partial<Schema<'ProductAccess'>> = {}): Schema<'ProductAccess'> => ({
  product: 'EXTENSION',
  source: 'FREE',
  plan_name: 'Free',
  allowances: [
    { kind: 'TEXT', used: 20, limit: 20, extra: 0, runs_out_at: null },
    { kind: 'IMAGE', used: 4, limit: 5, extra: 0, runs_out_at: '2099-12-27T11:00:00Z' },
    { kind: 'AUDIO', used: 601, limit: null, extra: 0, runs_out_at: null },
  ],
  renews_at: '2099-01-11T07:00:00Z',
  ends_at: null,
  ...changes,
})

const order = (changes: Partial<Schema<'AdminOrder'>> = {}): Schema<'AdminOrder'> => ({
  id: 'order-1',
  created_at: '2026-12-20T06:00:00Z',
  status: 'PENDING',
  product: 'DESKTOP',
  plan_name: 'Pro',
  price: '399.00',
  period_days: 30,
  reference: '',
  settled_at: null,
  payment_started_at: null,
  razorpay_payment_id: null,
  user_id: 'user-1',
  user_email: 'asha@example.com',
  user_name: 'Asha Rao',
  ...changes,
})

describe('plans and prices', () => {
  const routes = {
    'GET /plans': [plan(), pro()],
    'GET /settings': settings(),
    'GET /payments/status': { mode: 'OFF', problem: null },
  }

  test('shows the limits and says when nobody can buy anything', async () => {
    openApp('/plans', routes)
    const extension = await screen.findByRole('region', { name: 'Browser extension' })
    expect(await within(extension).findByText('₹199.00 for 30 days')).toBeInTheDocument()
    expect(within(extension).getByText('Free, again every 30 days')).toBeInTheDocument()
    expect(within(extension).getByText(/Nobody can buy a plan yet/)).toBeInTheDocument()
  })

  test('a changed price is sent with everything else of the plan', async () => {
    const { server, user: actor } = openApp('/plans', { ...routes, 'PUT /plans/plan-pro': pro({ price: '249.50' }) })
    await actor.click(await screen.findByRole('button', { name: 'Manage the plan Pro of the Browser extension' }))
    await actor.click(await screen.findByRole('menuitem', { name: 'Edit plan' }))
    const price = await screen.findByRole('textbox', { name: 'Price' })
    await actor.clear(price)
    await actor.type(price, 'free')
    await actor.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(await screen.findByText('Enter a price in rupees, such as 199.')).toBeInTheDocument()
    await actor.clear(price)
    await actor.type(price, '249.50')
    await actor.click(screen.getByRole('checkbox', { name: 'Show it on the website' }))
    await actor.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(await screen.findByText('Saved Pro')).toBeInTheDocument()
    expect(server.calls('PUT /plans/plan-pro')[0]?.body).toEqual({
      name: 'Pro',
      description: '',
      price: '249.50',
      period_days: 30,
      text_limit: null,
      image_limit: 5,
      audio_minutes: 15,
      is_public: true,
      is_recommended: false,
      position: 1,
    })
  })

  test('a new plan needs a price, and the free plan has none and cannot be deleted', async () => {
    const { user: actor } = openApp('/plans', routes)
    await actor.click(await screen.findByRole('button', { name: 'Manage the plan Free of the Browser extension' }))
    expect(screen.queryByRole('menuitem', { name: 'Delete plan' })).not.toBeInTheDocument()
    await actor.click(screen.getByRole('menuitem', { name: 'Edit plan' }))
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveValue('Free')
    expect(screen.queryByRole('textbox', { name: 'Price' })).not.toBeInTheDocument()
    await actor.click(screen.getByRole('button', { name: 'Cancel' }))
    await actor.click(screen.getByRole('button', { name: 'Add a plan for the Windows app' }))
    await actor.type(await screen.findByRole('textbox', { name: 'Name' }), 'Max')
    await actor.click(screen.getByRole('button', { name: 'Add plan' }))
    expect(await screen.findByText('Enter a price in rupees, such as 199.')).toBeInTheDocument()
  })

  test('making a product free for everybody asks first', async () => {
    const { server, user: actor } = openApp('/plans', { ...routes, 'PATCH /settings': settings({ desktop_free_for_all: true }) })
    const desktop = await screen.findByRole('region', { name: 'Windows app' })
    await actor.click(await within(desktop).findByRole('switch', { name: /Free for everybody/ }))
    expect(server.calls('PATCH /settings')).toHaveLength(0)
    await actor.click(await screen.findByRole('button', { name: 'Make it free' }))
    await waitFor(() => expect(server.calls('PATCH /settings')[0]?.body).toEqual({ desktop_free_for_all: true }))
    expect(await within(desktop).findByText(/Everybody uses it without limits/)).toBeInTheDocument()
  })

  test('the address for questions has to be one', async () => {
    const { server, user: actor } = openApp('/plans', { ...routes, 'PATCH /settings': settings({ support_email: 'help@example.com' }) })
    const field = await screen.findByRole('textbox', { name: 'Email address for questions' })
    await actor.type(field, 'help')
    await actor.click(screen.getByRole('button', { name: 'Save how to pay' }))
    expect(await screen.findByText('Enter an email address, such as help@example.com.')).toBeInTheDocument()
    await actor.type(field, '@example.com')
    await actor.click(screen.getByRole('button', { name: 'Save how to pay' }))
    await waitFor(() => expect(server.calls('PATCH /settings')[0]?.body).toEqual({ support_email: 'help@example.com' }))
  })
})

describe('paying on the website', () => {
  const routes = { 'GET /plans': [plan(), pro()], 'GET /settings': settings() }
  const region = () => screen.findByRole('region', { name: 'Paying on the website' })

  test.each([
    ['OFF', null, 'Not set up', false],
    ['TEST', null, 'Test mode', true],
    ['LIVE', null, 'Takes real money', true],
    ['LIVE', 'KEYS_REFUSED', 'Razorpay refuses the keys', true],
    ['TEST', 'NOT_REACHED', 'Razorpay does not answer as it should', true],
  ] as const)('%s %s: %s', async (mode, problem, title, canSwitch) => {
    openApp('/plans', { ...routes, 'GET /payments/status': { mode, problem } })
    const section = await region()
    expect(await within(section).findByText(title)).toBeInTheDocument()
    await waitFor(() => expect(within(section).queryAllByRole('switch')).toHaveLength(canSwitch ? 1 : 0))
    expect(within(section).queryAllByRole('button', { name: 'Ask Razorpay again' })).toHaveLength(problem ? 1 : 0)
  })

  test('it can be stopped without touching the keys', async () => {
    const { server, user: actor } = openApp('/plans', {
      ...routes,
      'GET /payments/status': { mode: 'LIVE', problem: null },
      'PATCH /settings': settings({ online_payment_enabled: false }),
    })
    await actor.click(await within(await region()).findByRole('switch', { name: /People pay on the website/ }))
    expect(await screen.findByText('People now order and pay you directly')).toBeInTheDocument()
    expect(server.calls('PATCH /settings')[0]?.body).toEqual({ online_payment_enabled: false })
    expect(await within(await region()).findByText(/people order and pay you directly/)).toBeInTheDocument()
  })
})

describe('orders', () => {
  test('a payment on the website shows its number, and one that has only begun says so', async () => {
    openApp('/orders', {
      'GET /orders': page([
        order({ id: 'order-2', status: 'PAID', razorpay_payment_id: 'pay_123' }),
        order({ payment_started_at: '2026-12-20T06:01:00Z' }),
      ]),
    })
    expect(await screen.findByText('Razorpay pay_123')).toBeInTheDocument()
    expect(screen.getByText(/Began to pay on the website/)).toBeInTheDocument()
  })

  test('confirming a payment starts the plan', async () => {
    const { server, user: actor } = openApp('/orders', { 'GET /orders': page([order()]), 'POST /orders/order-1/confirm': undefined })
    expect(await screen.findByRole('link', { name: 'Orders, 1 waiting' })).toBeInTheDocument()
    await actor.click(await screen.findByRole('button', { name: 'Confirm the payment of Asha Rao' }))
    expect(await screen.findByRole('dialog', { name: 'Has Asha Rao paid ₹399.00?' })).toBeInTheDocument()
    await actor.type(screen.getByRole('textbox', { name: /Number of the payment/ }), 'UPI 4417')
    await actor.click(screen.getByRole('button', { name: 'Confirm payment' }))
    expect(await screen.findByText('Pro has started for Asha Rao')).toBeInTheDocument()
    expect(server.calls('POST /orders/order-1/confirm')[0]?.body).toEqual({ reference: 'UPI 4417' })
  })

  test('an order that was settled meanwhile says so', async () => {
    const { user: actor } = openApp('/orders', {
      'GET /orders': page([order()]),
      'POST /orders/order-1/decline': () => fail(409, 'order_settled', 'This order is settled already.'),
    })
    await actor.click(await screen.findByRole('button', { name: 'Decline the order of Asha Rao' }))
    await actor.click(await screen.findByRole('button', { name: 'Decline order' }))
    expect(await screen.findByText('This order is settled already.')).toBeInTheDocument()
  })

  test('nobody has ordered yet, and a filter without matches', async () => {
    const { server, user: actor } = openApp('/orders')
    expect(await screen.findByText('Nobody has ordered yet')).toBeInTheDocument()
    await chooseOption(actor, screen.getByRole('combobox', { name: 'Status' }), 'Waiting for payment')
    expect(await screen.findByText('No order is waiting')).toBeInTheDocument()
    expect(server.calls('GET /orders').at(-1)?.query).toMatchObject({ status: 'PENDING' })
  })
})

test('customers show what is used up and what will be', async () => {
  const customer: Schema<'CustomerOut'> = {
    id: 'user-1',
    email: 'asha@example.com',
    full_name: 'Asha Rao',
    created_at: '2026-12-01T06:00:00Z',
    last_asked_at: null,
    requests: 0,
    cost: '0',
    access: [access(), access({ product: 'DESKTOP', source: 'PAID', plan_name: 'Pro', renews_at: null, ends_at: '2099-01-23T10:00:00Z' })],
  }
  openApp('/customers', { 'GET /customers': page([customer]) })
  const extension = await screen.findByRole('region', { name: 'Browser extension of Asha Rao' })
  expect(within(extension).getByText('20 of 20')).toBeInTheDocument()
  expect(within(extension).getByText('Used up')).toBeInTheDocument()
  expect(within(extension).getByText(/At this pace used up on 27 December/)).toBeInTheDocument()
  expect(within(extension).getByText('11 minutes, no limit')).toBeInTheDocument()
  expect(within(extension).getByRole('meter', { name: 'Browser extension, image answers' })).toHaveAttribute('aria-valuetext', '4 of 5 used')
  expect(screen.getByRole('region', { name: 'Windows app of Asha Rao' })).toHaveTextContent('Pro. Until 23 January')
  expect(screen.getByText('Has never asked')).toBeInTheDocument()
})

describe('the limits of one person', () => {
  const grant: Schema<'GrantOut'> = {
    id: 'grant-1',
    created_at: '2026-12-20T06:00:00Z',
    product: 'EXTENSION',
    is_unlimited: false,
    text_extra: 50,
    image_extra: 0,
    audio_minutes_extra: 60,
    expires_at: null,
    note: 'Asked by phone',
  }
  const none = { access: [access(), access({ product: 'DESKTOP' })], grants: [], subscriptions: [] }
  const routes = {
    'GET /users/user-1': { ...user(), active_sessions: [] },
    'GET /users/user-1/access': none,
    'GET /plans': [plan(), pro()],
  }

  test('giving more needs an amount and is sent for one product', async () => {
    const { server, user: actor } = openApp('/users/user-1', { ...routes, 'POST /users/user-1/grants': { ...none, grants: [grant] } })
    await actor.click(await screen.findByRole('button', { name: 'Give more of the Browser extension' }))
    await actor.click(await screen.findByRole('button', { name: 'Give more' }))
    expect(await screen.findByText('Enter at least one amount.')).toBeInTheDocument()
    await actor.type(screen.getByRole('textbox', { name: 'Listening' }), '120')
    await actor.type(screen.getByRole('textbox', { name: 'For how long' }), '7')
    await actor.click(screen.getByRole('button', { name: 'Give more' }))
    expect(await screen.findByText('Asha Rao can use more now')).toBeInTheDocument()
    expect(server.calls('POST /users/user-1/grants')[0]?.body).toEqual({
      product: 'EXTENSION',
      is_unlimited: false,
      text_extra: 0,
      image_extra: 0,
      audio_minutes_extra: 120,
      days: 7,
      note: '',
    })
  })

  test('the limits can be lifted completely', async () => {
    const { server, user: actor } = openApp('/users/user-1', { ...routes, 'POST /users/user-1/grants': none })
    await actor.click(await screen.findByRole('button', { name: 'Give more of the Windows app' }))
    await actor.click(await screen.findByRole('radio', { name: /No limits/ }))
    expect(screen.queryByRole('textbox', { name: 'Listening' })).not.toBeInTheDocument()
    await actor.click(screen.getByRole('button', { name: 'Lift the limits' }))
    await waitFor(() =>
      expect(server.calls('POST /users/user-1/grants')[0]?.body).toMatchObject({ product: 'DESKTOP', is_unlimited: true, days: null }),
    )
  })

  test('an extra is taken back and a plan is given', async () => {
    const { server, user: actor } = openApp('/users/user-1', {
      ...routes,
      'GET /users/user-1/access': { ...none, grants: [grant] },
      'DELETE /users/user-1/grants/grant-1': none,
      'POST /users/user-1/subscriptions': none,
    })
    await actor.click(await screen.findByRole('button', { name: 'Take back: 50 text answers, 60 minutes of listening' }))
    await actor.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Take back' }))
    await waitFor(() => expect(server.calls('DELETE /users/user-1/grants/grant-1')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await actor.click(screen.getByRole('button', { name: 'Give a plan of the Browser extension' }))
    await chooseOption(actor, await screen.findByRole('combobox', { name: 'Plan' }), 'Pro')
    await actor.click(screen.getByRole('button', { name: 'Give plan' }))
    await waitFor(() => expect(server.calls('POST /users/user-1/subscriptions')[0]?.body).toEqual({ plan_id: 'plan-pro', days: null }))
  })
})
