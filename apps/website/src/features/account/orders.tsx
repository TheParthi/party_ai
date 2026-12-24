/** Orders: the ones that wait for a payment say how to pay, the others are a short history. */
import { useState } from 'react'
import { Button } from '@quickassist/ui/button'
import { ConfirmDialog } from '@quickassist/ui/confirm-dialog'
import { StatusBadge, type StatusTone } from '@quickassist/ui/status-badge'
import { formatDate, formatDay } from '@quickassist/ui/lib/format'
import { PaymentNote } from '@/components/payment'
import { ApiError } from '@/lib/api'
import { reasonOf } from '@/lib/reason'
import { formatPrice } from '../plans/format'
import { PRODUCTS } from '../site/api'
import { useCancelOrder, type Order } from './api'

const STATES: Record<Order['status'], { tone: StatusTone; words: string }> = {
  PENDING: { tone: 'pending', words: 'Waiting for the payment' },
  PAID: { tone: 'success', words: 'Paid' },
  DECLINED: { tone: 'danger', words: 'Declined' },
  CANCELLED: { tone: 'neutral', words: 'Taken back by you' },
}

export function Orders({ orders }: { orders: Order[] }) {
  const pending = orders.filter(({ status }) => status === 'PENDING')
  const settled = orders.filter(({ status }) => status !== 'PENDING')
  if (orders.length === 0) return null
  return (
    <section id="orders" aria-label="Orders" className="border-t py-10 md:py-12">
      <h2 className="type-figure">Orders</h2>
      {pending.length > 0 && (
        <div className="mt-8 space-y-8">
          {pending.map((order) => (
            <Pending key={order.id} order={order} />
          ))}
        </div>
      )}
      {settled.length > 0 && <Settled orders={settled} />}
    </section>
  )
}

function Pending({ order }: { order: Order }) {
  const [asking, setAsking] = useState(false)
  const cancel = useCancelOrder()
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
        <h4 className="font-semibold">How to pay</h4>
        <PaymentNote />
        <p>
          A person checks the payment and then switches the plan on. The {order.period_days} days start at that moment.
        </p>
        <Button onClick={() => setAsking(true)} className="h-11">
          Take back this order
        </Button>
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
              {order.reference && <span className="block text-sm wrap-anywhere text-muted">{order.reference}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
