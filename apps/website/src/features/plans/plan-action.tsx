import { Check } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { useOnlinePayment } from '@/components/payment'
import { useAccount } from '@/features/account/api'
import { entrance } from '@/lib/return-path'
import { useSession } from '@/lib/session'
import { useSite, type Plan } from '../site/api'

/** Where a visitor comes back to after signing up with a plan in mind. */
export const orderPath = (plan: Pick<Plan, 'id'>) => `/pricing?plan=${plan.id}`

type PlanActionProps = {
  plan: Plan
  /** Without it, the plan is ordered on the page with the prices. */
  onChoose?: (plan: Plan) => void
}

/** What this visitor can do with a plan. The recommended one has the button, the others a link. */
export function PlanAction({ plan, onChoose }: PlanActionProps) {
  const signedIn = useSession().status === 'signed-in'
  const closed = useSite().data?.signup_enabled === false
  const account = useAccount().data
  const access = account?.access.find((one) => one.product === plan.product)
  const isMine = access?.plan_name === plan.name && access.source === (plan.is_free ? 'FREE' : 'PAID')
  // Somebody who can pay here simply goes on: choosing the plan again takes up the order that waits.
  const waits = useOnlinePayment() === 'OFF'
  const isOrdered = account?.orders.some(
    (order) => order.status === 'PENDING' && order.product === plan.product && order.plan_name === plan.name,
  )

  if (plan.is_free) {
    if (isMine) return <Mine />
    if (signedIn) return <p className="text-sm text-muted">Every account has it from the start.</p>
    if (closed) return <p className="text-sm text-muted">New accounts cannot be made at the moment.</p>
    return <Choice to="/signup" label="Start free" />
  }
  if (isOrdered && waits) return <Choice to="/account#orders" label="Ordered. See how to pay" />
  const label = isMine ? `Order ${plan.name} again` : `Choose ${plan.name}`
  return (
    <span className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {signedIn ? (
        <Choice
          to={orderPath(plan)}
          label={label}
          main={plan.is_recommended}
          onChoose={onChoose && (() => onChoose(plan))}
        />
      ) : (
        <Choice
          to={entrance(closed ? '/signin' : '/signup', orderPath(plan))}
          label={label}
          main={plan.is_recommended}
        />
      )}
      {isMine && <Mine />}
    </span>
  )
}

const Mine = () => (
  <span className="flex items-center gap-2 font-medium">
    <Check aria-hidden className="size-4.5" />
    Your plan
  </span>
)

function Choice({ to, label, main, onChoose }: { to: string; label: string; main?: boolean; onChoose?: () => void }) {
  if (main) {
    if (onChoose) {
      return (
        <Button variant="primary" className="h-12 px-6 text-base" onClick={onChoose}>
          {label}
        </Button>
      )
    }
    return (
      <Button asChild variant="primary" className="h-12 px-6 text-base">
        <Link to={to}>{label}</Link>
      </Button>
    )
  }
  const classes = 'link inline-flex min-h-11 items-center font-medium'
  if (onChoose) {
    return (
      <button type="button" className={classes} onClick={onChoose}>
        {label}
      </button>
    )
  }
  return (
    <Link to={to} className={classes}>
      {label}
    </Link>
  )
}
