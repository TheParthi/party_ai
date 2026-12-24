/** Confirms the order of a plan, and then says how to pay for it. Nothing is charged on the site. */
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { Dialog, DialogFooter } from '@quickassist/ui/dialog'
import { FormError } from '@quickassist/ui/field'
import { formatDay } from '@quickassist/ui/lib/format'
import { PaymentNote } from '@/components/payment'
import { reasonOf } from '@/lib/reason'
import { useAccount, useOrderPlan, type Order } from '../account/api'
import { PRODUCTS, type Plan } from '../site/api'
import { formatPrice, limitsOf } from './format'

export function OrderDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const order = useOrderPlan()
  const [placed, setPlaced] = useState<Order>()
  const product = PRODUCTS[plan.product].inText
  const price = `${formatPrice(plan.price)} for ${plan.period_days} days`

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
      description={placed ? `${plan.name}, ${product}, ${price}` : price}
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
        <div className="space-y-5">
          <ul className="divide-y border-y">
            {limitsOf(plan).map(({ amount, unit }) => (
              <li key={unit} className="py-2.5">
                <strong className="font-semibold">{amount}</strong> {unit}
              </li>
            ))}
          </ul>
          <Replaces plan={plan} />
          <p className="text-muted">Nothing is charged now. After ordering you see how to pay.</p>
          <FormError message={order.error ? reasonOf(order.error) : undefined} />
          <DialogFooter>
            <Button variant="primary" className="h-12 px-6" pending={order.isPending} onClick={() => void submit()}>
              Place the order
            </Button>
            <Button className="h-12 px-6" disabled={order.isPending} onClick={onClose}>
              Not now
            </Button>
          </DialogFooter>
        </div>
      )}
    </Dialog>
  )
}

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
