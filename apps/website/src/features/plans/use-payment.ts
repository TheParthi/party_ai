/** One payment, from the button to the running plan. */
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { flushSync } from 'react-dom'
import type { Schema } from '@quickassist/shared-types'
import { api, ApiError } from '@/lib/api'
import { loadPaymentWindow, openPaymentWindow, PaymentError, type PaymentProof } from '@/lib/razorpay'
import { reasonOf } from '@/lib/reason'
import { useSession } from '@/lib/session'
import { usePaymentCheck, type Account, type Order } from '../account/api'
import { PRODUCTS } from '../site/api'

export type Stage =
  | { name: 'idle' }
  | { name: 'starting' }
  | { name: 'not-started'; reason: string }
  /** The window of Razorpay lies over the page. */
  | { name: 'open' }
  | { name: 'not-paid'; reason?: string }
  | { name: 'checking' }
  | { name: 'paid'; order: Order }
  /** Razorpay says it was paid, and the money has not been seen yet. */
  | { name: 'on-its-way'; paymentId: string }
  | { name: 'refused'; paymentId: string }

export type Payment = ReturnType<typeof usePayment>

export function usePayment() {
  const client = useQueryClient()
  const session = useSession()
  const [stage, setStage] = useState<Stage>({ name: 'idle' })
  const [order, setOrder] = useState<Order>()
  const run = useRef(0)
  const late = usePaymentCheck(stage.name === 'on-its-way' ? order?.id : undefined, 5_000)

  /** `place` makes the order, or gives one that waits already. */
  async function pay(place: () => Promise<Order>) {
    const mine = ++run.current
    // Whoever closed the dialog is not interrupted any more. The payment itself goes on.
    const show = (next: Stage) => run.current === mine && setStage(next)
    show({ name: 'starting' })
    let placed: Order | undefined
    try {
      const code = loadPaymentWindow()
      code.catch(() => undefined) // Its problem comes up below.
      placed = await place()
      setOrder(placed)
      const payment = await api.post<Schema<'PaymentOut'>>(`/account/orders/${placed.id}/payment`)
      await code
      if (run.current !== mine) return
      // Our own dialog holds the keyboard and the mouse until it is gone, so it goes first.
      flushSync(() => show({ name: 'open' }))
      await new Promise((resolve) => setTimeout(resolve))
      const outcome = await openPaymentWindow({
        key: payment.key_id,
        order_id: payment.order_id,
        amount: payment.amount,
        currency: payment.currency,
        description: `${placed.plan_name} for the ${PRODUCTS[placed.product].inText}, ${placed.period_days} days`,
        prefill:
          session.status === 'signed-in'
            ? { name: session.user.full_name, email: session.user.email }
            : { name: '', email: '' },
      })
      if (!outcome.proof) return void show({ name: 'not-paid', reason: outcome.failure })
      show({ name: 'checking' })
      const result = await confirm(placed.id, outcome.proof)
      await client.invalidateQueries({ queryKey: ['account'] })
      show(result)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'order_settled') {
        // Paid before, and this browser never heard of it.
        await client.invalidateQueries({ queryKey: ['account'] })
        const orders = client.getQueryData<Account>(['account'])?.orders
        const paid = orders?.find(({ id, status }) => id === placed?.id && status === 'PAID')
        if (paid) return void show({ name: 'paid', order: paid })
      }
      // The administrator has switched it off since this page was opened.
      if (error instanceof ApiError && error.code === 'no_online_payment')
        void client.invalidateQueries({ queryKey: ['site'] })
      show({ name: 'not-started', reason: error instanceof PaymentError ? error.message : reasonOf(error) })
    }
  }

  return {
    /** What is paid for, as soon as the order exists. */
    order,
    stage: late?.status === 'PAID' ? ({ name: 'paid', order: late } satisfies Stage) : stage,
    pay,
    close: () => {
      run.current += 1
      setStage({ name: 'idle' })
    },
  }
}

async function confirm(orderId: string, proof: PaymentProof): Promise<Stage> {
  const paymentId = proof.razorpay_payment_id
  try {
    const order = await api.post<Order>(`/account/orders/${orderId}/payment/verify`, proof)
    return order.status === 'PAID' ? { name: 'paid', order } : { name: 'on-its-way', paymentId }
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) return { name: 'refused', paymentId }
    // The connection or our server failed. The server finds the payment by itself.
    return { name: 'on-its-way', paymentId }
  }
}
