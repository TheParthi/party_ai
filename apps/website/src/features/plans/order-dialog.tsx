/** Confirms the choice of a plan. It is paid right away, or, while nobody can pay here, it says how to pay. */
import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { Dialog, DialogFooter } from '@quickassist/ui/dialog'
import { FormError } from '@quickassist/ui/field'
import { formatDay } from '@quickassist/ui/lib/format'
import { ToNewTab } from '@/components/links'
import { PaymentNote, TestMode, useOnlinePayment } from '@/components/payment'
import { PaymentError } from '@/lib/razorpay'
import { reasonOf } from '@/lib/reason'
import { useAccount, useOrderPlan, type Order } from '../account/api'
import { PRODUCTS, type Plan } from '../site/api'
import { formatPrice, limitsOf } from '@quickassist/ui/lib/plans'
import { PaymentDialog } from './payment-dialog'
import { usePayment, type Payment } from './use-payment'

type OrderDialogProps = { plan: Plan; onClose: () => void }

export function OrderDialog(props: OrderDialogProps) {
  const online = useOnlinePayment() !== 'OFF'
  const payment = usePayment()
  const { name } = payment.stage
  if (name === 'idle' || name === 'starting' || name === 'not-started')
    return online ? <PayNow {...props} payment={payment} /> : <PayLater {...props} />
  return <PaymentDialog payment={payment} onClose={props.onClose} />
}

const offerOf = (plan: Plan) => `${formatPrice(plan.price)} for ${plan.period_days} days`

function PayNow({ plan, onClose, payment }: OrderDialogProps & { payment: Payment }) {
  const client = useQueryClient()
  const { mutateAsync: order } = useOrderPlan()
  const { stage } = payment
  const starting = stage.name === 'starting'

  async function place() {
    const placed = await order(plan.id)
    if (placed.price === plan.price && placed.period_days === plan.period_days) return placed
    await client.invalidateQueries({ queryKey: ['site'] })
    throw new PaymentError('This plan has just been changed. Look at it once more before you pay.')
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !starting && onClose()}
      title={`${plan.name} for the ${PRODUCTS[plan.product].inText}`}
      description={offerOf(plan)}
    >
      <Contents plan={plan}>
        <p className="text-muted">
          You pay in a window of Razorpay, by UPI, card or your bank. The plan starts at once and does not renew by
          itself.
        </p>
        <Rules />
        <TestMode />
        <FormError message={stage.name === 'not-started' ? stage.reason : undefined} />
        <DialogFooter>
          <Button variant="primary" className="h-12 px-6" pending={starting} onClick={() => void payment.pay(place)}>
            Pay {formatPrice(plan.price)}
          </Button>
          <Button className="h-12 px-6" disabled={starting} onClick={onClose}>
            Not now
          </Button>
        </DialogFooter>
      </Contents>
    </Dialog>
  )
}

/** The order waits until an administrator has seen the payment. */
function PayLater({ plan, onClose }: OrderDialogProps) {
  const order = useOrderPlan()
  const [placed, setPlaced] = useState<Order>()
  const product = PRODUCTS[plan.product].inText

  async function submit() {
    try {
      setPlaced(await order.mutateAsync(plan.id))
    } catch {
      // The message is shown in the dialog.
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !order.isPending && onClose()}
      title={placed ? 'Your order is placed' : `Order ${plan.name} for the ${product}?`}
      description={placed ? `${plan.name}, ${product}, ${offerOf(plan)}` : offerOf(plan)}
    >
      {placed ? (
        <div className="space-y-4">
          <p className="font-medium">How to pay</p>
          <PaymentNote />
          <p className="text-muted">
            A person checks the payment and then switches the plan on. Your account shows it as soon as that has
            happened.
          </p>
          <DialogFooter>
            <Button asChild variant="primary" className="h-12 px-6">
              <Link to="/account">Go to your account</Link>
            </Button>
          </DialogFooter>
        </div>
      ) : (
        <Contents plan={plan}>
          <p className="text-muted">Nothing is charged now. After ordering you see how to pay.</p>
          <Rules />
          <FormError message={order.error ? reasonOf(order.error) : undefined} />
          <DialogFooter>
            <Button variant="primary" className="h-12 px-6" pending={order.isPending} onClick={() => void submit()}>
              Place the order
            </Button>
            <Button className="h-12 px-6" disabled={order.isPending} onClick={onClose}>
              Not now
            </Button>
          </DialogFooter>
        </Contents>
      )}
    </Dialog>
  )
}

function Contents({ plan, children }: { plan: Plan; children: ReactNode }) {
  return (
    <div className="space-y-5">
      <ul className="divide-y border-y">
        {limitsOf(plan).map(({ amount, unit }) => (
          <li key={unit} className="py-2.5">
            <strong className="font-semibold">{amount}</strong> {unit}
          </li>
        ))}
      </ul>
      <p>{PRODUCTS[plan.product].needs}</p>
      <Replaces plan={plan} />
      {children}
    </div>
  )
}

/** What somebody agrees to by paying. */
const Rules = () => (
  <p className="text-muted">
    The <ToNewTab to="/terms">terms</ToNewTab> apply, and the rules for <ToNewTab to="/refunds">refunds</ToNewTab>.
  </p>
)

/** The same plan again is added at the end. Another one takes the place of the one that runs. */
function Replaces({ plan }: { plan: Plan }) {
  const running = useAccount().data?.access.find((one) => one.product === plan.product && one.source === 'PAID')
  if (!running?.ends_at) return null
  return (
    <p>
      {running.plan_name === plan.name
        ? `You have ${plan.name} until ${formatDay(running.ends_at)}. The new period starts after that.`
        : `It takes the place of your ${running.plan_name} plan, which would run until ${formatDay(running.ends_at)}.`}
    </p>
  )
}
