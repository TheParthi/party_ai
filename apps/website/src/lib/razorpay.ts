/** The payment window of Razorpay. Its code is only loaded when somebody pays. */
import logo from '@/assets/logo.png?inline'

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js'
const PATIENCE_MS = 20_000

/** What the window reports after a payment. Only the backend can tell whether it is true. */
export type PaymentProof = {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

type Shown = {
  key: string
  order_id: string
  amount: number
  currency: string
  description: string
  prefill: { name: string; email: string }
}

type Options = Shown & {
  name: string
  image: string
  theme: { color: string; backdrop_color: string }
  handler: (proof: PaymentProof) => void
  modal: { ondismiss: () => void }
}

type Checkout = new (options: Options) => {
  open: () => void
  on: (event: 'payment.failed', listener: (event: { error: { description?: string } }) => void) => void
}

declare global {
  interface Window {
    Razorpay?: Checkout
  }
}

/** Its message is written for the person who pays. */
export class PaymentError extends Error {}

let loading: Promise<Checkout> | undefined

/** Can be asked for again after a failure. */
export function loadPaymentWindow(): Promise<Checkout> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  loading ??= new Promise<Checkout>((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src: SCRIPT })
    const fail = () => {
      script.remove()
      reject(
        new PaymentError(
          'The payment window of Razorpay could not be loaded. Check your connection, turn off an ad blocker for this page, and try again.',
        ),
      )
    }
    const timer = setTimeout(fail, PATIENCE_MS)
    script.onerror = () => {
      clearTimeout(timer)
      fail()
    }
    script.onload = () => {
      clearTimeout(timer)
      if (window.Razorpay) resolve(window.Razorpay)
      else fail()
    }
    document.head.append(script)
  }).finally(() => (loading = undefined))
  return loading
}

export type Outcome = { proof: PaymentProof } | { proof: null; failure?: string }

/** Waits until the person has paid or has closed the window. A failed try can be repeated inside of it. */
export async function openPaymentWindow(shown: Shown): Promise<Outcome> {
  const Razorpay = await loadPaymentWindow()
  return new Promise((resolve) => {
    let failure: string | undefined
    const checkout = new Razorpay({
      ...shown,
      name: 'Party',
      // Inside the script, because the page of Razorpay cannot fetch a picture from a computer in development.
      image: logo,
      theme: { color: '#17683b', backdrop_color: 'rgba(0, 0, 0, 0.72)' },
      // It sometimes hands over more than these three.
      handler: ({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) =>
        resolve({ proof: { razorpay_order_id, razorpay_payment_id, razorpay_signature } }),
      modal: { ondismiss: () => resolve({ proof: null, failure }) },
    })
    checkout.on('payment.failed', ({ error }) => (failure = error.description))
    checkout.open()
  })
}
