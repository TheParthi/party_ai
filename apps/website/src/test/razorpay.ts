import { act } from '@testing-library/react'

type Options = {
  key: string
  order_id: string
  amount: number
  prefill: { name: string; email: string }
  handler: (report: object) => void
  modal: { ondismiss: () => void }
}

export const PROOF = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'signed' }

/** Stands in for the code of Razorpay. The test does what a person does in its window. */
export function fakeRazorpay() {
  const windows: { options: Options; pay: () => void; fail: (description: string) => void; close: () => void }[] = []
  class Razorpay {
    private failed: (event: object) => void = () => {}
    constructor(private options: Options) {}
    on(_event: 'payment.failed', listener: (event: object) => void) {
      this.failed = listener
    }
    open() {
      windows.push({
        options: this.options,
        // The real one adds more fields for some accounts.
        pay: () => act(() => this.options.handler({ ...PROOF, org_name: 'Party' })),
        fail: (description) => this.failed({ error: { description } }),
        close: () => act(() => this.options.modal.ondismiss()),
      })
    }
  }
  vi.stubGlobal('Razorpay', Razorpay)
  /** The window that was opened last, once there are `count` of them. */
  return async (count = 1) => {
    await vi.waitFor(() => expect(windows).toHaveLength(count), 5_000)
    return windows.at(-1)!
  }
}
