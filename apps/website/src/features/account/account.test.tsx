import { screen, waitFor, within } from '@testing-library/react'
import { fail } from '@/test/mock-api'
import { openSite } from '@/test/render-app'
import { access, account, allowance, order, site, user } from '@/test/samples'
import type { Account } from './api'

const open = (changes: Partial<Account> = {}, routes = {}) =>
  openSite('/account', { 'GET /account': account(changes), ...routes }, user())
const headline = () => screen.findByRole('heading', { level: 1, name: (name) => name !== 'Your account' })
const product = (name: string) => screen.findByRole('region', { name })

test('a new account: everything is left, and the next step is to get Party', async () => {
  open()
  expect(await headline()).toHaveTextContent('Nothing used yet')
  const extension = await product('Browser extension')
  expect(within(extension).getByText('0 of 20 used')).toBeVisible()
  expect(within(extension).getByText('minutes of listening left')).toBeVisible()
  expect(within(extension).getByText('Starts again on 11 January.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Get Party' })).toHaveAttribute('href', '/download')
})

test('used up: says what, where and when it starts again', async () => {
  const empty = [allowance('TEXT', 20, 20), allowance('IMAGE', 1, 5), allowance('AUDIO', 0, 900)]
  open({ access: [access({ allowances: empty }), access({ product: 'DESKTOP' })] })
  expect(await headline()).toHaveTextContent(/Text answers are used up/)
  expect(screen.getByText(/You start again with the full amount on 11 January/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'See bigger plans' })).toHaveAttribute('href', '/pricing')
})

test('a paid plan: until when, the extra and the forecast', async () => {
  const allowances = [
    allowance('TEXT', 1400, 1600, { extra: 100, runs_out_at: '2027-01-02T06:00:00Z' }),
    allowance('IMAGE', 10, null),
    allowance('AUDIO', 60, 18_000),
  ]
  const paid = access({
    source: 'PAID',
    plan_name: 'Pro',
    renews_at: null,
    ends_at: '2027-01-20T06:00:00Z',
    allowances,
  })
  open({ access: [paid, access({ product: 'DESKTOP' })] })
  const extension = await product('Browser extension')
  expect(within(extension).getByText('Pro plan')).toBeVisible()
  expect(within(extension).getByText('Runs until 20 January.')).toBeVisible()
  expect(within(extension).getByText(/100 answers of it as an extra/)).toBeVisible()
  expect(within(extension).getByText('At this pace used up on 2 January')).toBeVisible()
  expect(within(extension).getByText('No limit')).toBeVisible()
})

test.each([
  ['ADMINISTRATOR', 'Administrator'],
  ['FREE_FOR_ALL', 'Free for everybody'],
  ['GIVEN', 'Without limits'],
] as const)('%s has no limits and nothing to buy', async (source, title) => {
  const allowances = [
    allowance('TEXT', 3, null, { extra: 30 }),
    allowance('IMAGE', 0, null),
    allowance('AUDIO', 0, null),
  ]
  const free = { source, plan_name: null, renews_at: null, allowances }
  open({ access: [access(free), access({ ...free, product: 'DESKTOP' })] })
  const extension = await product('Browser extension')
  expect(within(extension).getByText(title)).toBeVisible()
  expect(within(extension).getAllByText('No limit')).toHaveLength(3)
  expect(within(extension).getByText('3 used')).toBeVisible()
  expect(within(extension).queryByText(/as an extra/)).not.toBeInTheDocument()
  expect(within(extension).queryByRole('link', { name: 'Choose a plan' })).not.toBeInTheDocument()
})

test('an order that waits says how to pay and can be taken back', async () => {
  const { server, actor } = open({ orders: [order()] })
  expect(await headline()).toHaveTextContent('Your Pro order waits for the payment')
  const waiting = screen.getByRole('article', { name: 'Pro for the browser extension' })
  expect(within(waiting).getByText(/Pay to party@bank/)).toBeVisible()
  server.on('DELETE /account/orders/order-1', () => {
    server.on('GET /account', account({ orders: [order({ status: 'CANCELLED' })] }))
    return undefined
  })
  await actor.click(within(waiting).getByRole('button', { name: 'Take back this order' }))
  const dialog = await screen.findByRole('alertdialog')
  await actor.click(within(dialog).getByRole('button', { name: 'Take back the order' }))
  expect(await screen.findByText('Taken back by you')).toBeVisible()
  expect(server.calls('DELETE /account/orders/order-1')).toHaveLength(1)
})

test('an order that was paid in the meantime is shown as paid, not as an error', async () => {
  const { server, actor } = open({ orders: [order()] })
  server.on('DELETE /account/orders/order-1', () => {
    server.on('GET /account', account({ orders: [order({ status: 'PAID' })] }))
    return fail(409, 'order_settled', 'This order is settled.')
  })
  await actor.click(await screen.findByRole('button', { name: 'Take back this order' }))
  await actor.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Take back the order' }))
  expect(await screen.findByText('Paid')).toBeVisible()
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('without a payment note, the support address is the way to pay', async () => {
  open({ orders: [order()], payment_note: '' })
  const waiting = await screen.findByRole('article', { name: 'Pro for the browser extension' })
  expect(within(waiting).getByRole('link', { name: 'help@party.example' })).toBeVisible()
})

test('a declined order keeps its reason', async () => {
  open({ orders: [order({ status: 'DECLINED', reference: 'The payment did not arrive.' })] })
  expect(await screen.findByText('Declined')).toBeVisible()
  expect(screen.getByText('The payment did not arrive.')).toBeVisible()
})

test('an account that cannot be loaded can be asked for again', async () => {
  const { server, actor } = open({}, { 'GET /account': () => fail(500, 'error', 'Traceback') })
  expect(await screen.findByText('Your plans could not be loaded')).toBeVisible()
  server.on('GET /account', account())
  await actor.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await headline()).toHaveTextContent('Nothing used yet')
})

describe('the receipt', () => {
  const paid = order({
    id: 'order-9',
    status: 'PAID',
    settled_at: '2026-12-24T06:00:00Z',
    razorpay_payment_id: 'pay_9',
  })
  const openReceipt = (path = '/account/orders/order-9', changes = {}) =>
    openSite(
      path,
      { 'GET /account': account({ orders: [paid, order({ id: 'order-1' })] }), 'GET /public/site': site(changes) },
      user(),
    )

  test('is reached from the order, and says who paid what to whom', async () => {
    const { actor } = openReceipt('/account')
    await actor.click(await screen.findByRole('link', { name: /^Receipt for Pro, Browser extension/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Receipt' })).toBeVisible()
    const sheet = within(screen.getByRole('article'))
    for (const text of [
      'Paid on 24 Dec 2026',
      /^Asha Rao Software\s12 Lake Road/,
      /asha@example.com$/,
      'pay_9',
      'order-9',
    ])
      expect(sheet.getByText(text)).toBeVisible()
    expect(sheet.getByRole('row', { name: /Pro for the browser extension ?30 days ₹199/ })).toBeVisible()
    expect(sheet.getByText('This is a receipt, not a tax invoice.')).toBeVisible()
    expect(document.title).toBe('Receipt 24 Dec 2026 | Party')
  })

  test('can be printed', async () => {
    const print = vi.fn()
    vi.stubGlobal('print', print)
    const { actor } = openReceipt()
    await actor.click(await screen.findByRole('button', { name: 'Print or save as PDF' }))
    expect(print).toHaveBeenCalledOnce()
  })

  test('says when the payment was only a test', async () => {
    openReceipt(undefined, { online_payment: 'TEST' })
    expect(await screen.findByText(/no real money was taken/)).toBeVisible()
  })

  test.each(['order-1', 'order-of-somebody-else'])('there is none for %s', async (id) => {
    openReceipt(`/account/orders/${id}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Where did this page go?' })).toBeVisible()
  })
})
