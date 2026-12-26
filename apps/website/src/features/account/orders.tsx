/** Orders: the ones that wait can be paid, or say how to pay. The others are a short history. */
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { ConfirmDialog } from '@quickassist/ui/confirm-dialog'
import { StatusBadge, type StatusTone } from '@quickassist/ui/status-badge'
import { formatDate, formatDay } from '@quickassist/ui/lib/format'
import { PaymentNote, TestMode, useOnlinePayment } from '@/components/payment'
import { ApiError } from '@/lib/api'
import { reasonOf } from '@/lib/reason'
import { formatPrice } from '@quickassist/ui/lib/plans'
import type { Payment } from '../plans/use-payment'
import { PRODUCTS } from '../site/api'
import { useCancelOrder, usePaymentCheck, type Order } from './api'

const STATES: Record<Order['status'], { tone: StatusTone; words: string }> = {
  PENDING: { tone: 'pending', words: 'Waiting for the payment' },
  PAID: { tone: 'success', words: 'Paid' },
  DECLINED: { tone: 'danger', words: 'Declined' },
  CANCELLED: { tone: 'neutral', words: 'Taken back by you' },
}

export function Orders({ orders, payment }: { orders: Order[]; payment: Payment }) {
  const pending = orders.filter(({ status }) => status === 'PENDING')
  const settled = orders.filter(({ status }) => status !== 'PENDING')
  if (orders.length === 0) return null
  return (
    <section id="orders" aria-label="Orders" className="border-t py-10 md:py-12">
      <h2 className="type-figure">Orders</h2>
      {pending.length > 0 && (
        <div className="mt-8 space-y-8">
          {pending.map((order) => (
            <Pending key={order.id} order={order} payment={payment} />
          ))}
        </div>
      )}
      {settled.length > 0 && <Settled orders={settled} />}
    </section>
  )
}

/** It is busy only for the order that is being paid. */
export function PayButton({ order, payment, className }: { order: Order; payment: Payment; className?: string }) {
  const busy = payment.stage.name === 'starting' || payment.stage.name === 'open'
  return (
    <Button
      variant="primary"
      className={className}
      disabled={busy}
      pending={busy && payment.order?.id === order.id}
      onClick={() => void payment.pay(() => Promise.resolve(order))}
    >
      Pay {formatPrice(order.price)}
    </Button>
  )
}

function Pending({ order, payment }: { order: Order; payment: Payment }) {
  const online = useOnlinePayment() !== 'OFF'
  const [asking, setAsking] = useState(false)
  const cancel = useCancelOrder()
  // Somebody may have paid in an app on the phone and closed this page before it was told.
  usePaymentCheck(order.payment_started_at ? order.id : undefined)
  const name = `${order.plan_name} for the ${PRODUCTS[order.product].inText}`
  return (
    <article
      aria-label={name}
      className="grid gap-x-16 gap-y-6 bg-moss p-6 sm:p-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
    >
      <div>
        <p className="type-figure">{formatPrice(order.price)}</p>
        <h3 className="mt-3 text-xl font-semibold">{name}</h3>
        <p className="text-muted">
          {order.period_days} days, ordered on {formatDay(order.created_at)}
        </p>
      </div>
      <div className="space-y-4">
        {online ? (
          <>
            <p>
              Pay in a window of Razorpay, by UPI, card or your bank. The {order.period_days} days start as soon as the
              payment has arrived.
            </p>
            <TestMode />
          </>
        ) : (
          <>
            <h4 className="font-semibold">How to pay</h4>
            <PaymentNote />
            <p>
              A person checks the payment and then switches the plan on. The {order.period_days} days start at that
              moment.
            </p>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          {online && <PayButton order={order} payment={payment} className="h-11 px-6" />}
          <Button onClick={() => setAsking(true)} className="h-11">
            Take back this order
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Take back the order of ${name}?`}
        description="Do this only if you have not paid. You can order the plan again at any time."
        // The dialog's other button is "Cancel", so this one needs another word.
        confirmLabel="Take back the order"
        onConfirm={() =>
          cancel.mutateAsync(order.id).catch((error: unknown) => {
            // Settled in the meantime: the page shows the new state, and there is nothing left to cancel.
            if (error instanceof ApiError && (error.code === 'order_settled' || error.status === 404)) return
            throw new Error(reasonOf(error))
          })
        }
      />
    </article>
  )
}

function Settled({ orders }: { orders: Order[] }) {
  return (
    <ul className="mt-8 border-b">
      {orders.map((order) => {
        const { tone, words } = STATES[order.status]
        return (
          <li
            key={order.id}
            className="grid gap-x-8 gap-y-1 border-t py-4 md:grid-cols-[7.5rem_minmax(0,1fr)_5rem_minmax(0,13rem)] lg:grid-cols-[8.5rem_minmax(0,1fr)_6rem_minmax(0,18rem)]"
          >
            <span className="text-muted">{formatDate(order.created_at)}</span>
            <span>
              {order.plan_name}, {PRODUCTS[order.product].name}
            </span>
            <span className="tabular-nums md:text-right">{formatPrice(order.price)}</span>
            <span>
              <StatusBadge tone={tone}>{words}</StatusBadge>
              {[order.reference, order.razorpay_payment_id].filter(Boolean).map((number) => (
                <span key={number} className="block text-sm wrap-anywhere text-muted">
                  {number}
                </span>
              ))}
              {order.status === 'PAID' && (
                <Link
                  to={`/account/orders/${order.id}`}
                  aria-label={`Receipt for ${order.plan_name}, ${PRODUCTS[order.product].name}, ${formatDate(order.created_at)}`}
                  className="link inline-flex min-h-11 items-center"
                >
                  Receipt
                </Link>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
