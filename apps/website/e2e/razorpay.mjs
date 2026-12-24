// Stands in for Razorpay: its API for our server, and the script of its payment window for the browser.
// The answers have the form that the test mode of Razorpay gave in December 2026.
import { createHmac, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

export async function startRazorpay(port) {
  const keyId = 'rzp_test_standin'
  const secret = randomBytes(12).toString('hex')
  const authorization = `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`
  const orders = new Map()
  let count = 0
  const next = (kind) => `${kind}_${String((count += 1)).padStart(14, '0')}`

  function answer(method, path, body) {
    const [, , kind, id, what] = path.split('/')
    if (kind === 'orders' && !id && method === 'POST') {
      const order = { id: next('order'), entity: 'order', status: 'created', ...body }
      orders.set(order.id, { order, payments: [] })
      return order
    }
    if (kind === 'refunds') return { entity: 'collection', count: 0, items: [] }
    if (kind === 'orders' && what === 'payments') return { entity: 'collection', items: orders.get(id)?.payments ?? [] }
    if (kind === 'orders') return orders.get(id)?.order
  }
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const known = request.headers.authorization === authorization
    const found = known && answer(request.method, request.url.split('?')[0], text && JSON.parse(text))
    const description = known ? 'The id provided does not exist' : 'Authentication failed'
    response.writeHead(found ? 200 : known ? 400 : 401, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(found || { error: { code: 'BAD_REQUEST_ERROR', description } }))
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${port}`,
    keyId,
    secret,
    /** Somebody pays. Returns what the window then hands to the page. */
    pay(orderId) {
      const { order, payments } = orders.get(orderId)
      const payment = {
        id: next('pay'),
        amount: order.amount,
        currency: order.currency,
        status: 'captured',
        order_id: orderId,
      }
      payments.unshift(payment)
      order.status = 'paid'
      return {
        razorpay_order_id: orderId,
        razorpay_payment_id: payment.id,
        razorpay_signature: createHmac('sha256', secret).update(`${orderId}|${payment.id}`).digest('hex'),
      }
    },
    /** In the place of checkout.js. The test reaches the window as `opened`. */
    script: `window.Razorpay = class {
      constructor(options) { this.options = options }
      on(_, listener) { this.failed = (description) => listener({ error: { description } }) }
      open() { window.opened = this }
    }`,
    close: () => server.close(),
  }
}
