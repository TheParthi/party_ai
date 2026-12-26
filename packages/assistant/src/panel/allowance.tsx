/** What the plan still allows in this program, and the way to more. Prices are on the website, which an administrator fills in. */
import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { platform } from '@platform'
import { Allowances, periodOf } from '@ui/allowances'
import { Button } from '@ui/button'
import { allowanceTone, describeTracker, isUsedUp, PRODUCT_NAMES, type Allowance, type ProductAccess } from '@ui/lib/allowance'
import { formatPrice, limitsInWords, periodOf as periodOfPlan, type Plan } from '@ui/lib/plans'
import { cn } from '@ui/lib/utils'
import { Skeleton } from '@ui/skeleton'
import { api, ApiError } from '@/api/client'
import { useChat } from './chat'
import { ALLOWANCE, queryClient, useConfig, usePublicSite } from './query'
import { update } from './workspace'

/** A server from before there were plans does not know the address. It limits nothing, so there is nothing to show. */
async function readAllowance() {
  try {
    return await api.get<ProductAccess>('/account/allowance')
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
export const useAllowance = () => useQuery({ queryKey: ALLOWANCE, queryFn: readAllowance, refetchOnMount: 'always' })
const OWN_PRODUCT = platform.kind === 'desktop' ? 'DESKTOP' : 'EXTENSION'

export const isAllowanceUsed = (error: unknown) => error instanceof ApiError && error.code === 'allowance_used'
/** Something that a plan could give more of. */
export const canBuy = ({ source }: ProductAccess) => source === 'FREE' || source === 'PAID' || source === 'NONE'

/** Opens the prices in the browser. Nothing while the server has not said where they are. */
export function PlansLink({ variant = 'secondary', size, className }: { variant?: 'primary' | 'secondary'; size?: 'sm'; className?: string }) {
  const address = useConfig().data?.website_url
  if (!address) return null
  return (
    <Button asChild variant={variant} size={size} className={className}>
      <a href={`${address}/pricing`} target="_blank" rel="noopener noreferrer">
        See plans
        <ExternalLink aria-hidden />
      </a>
    </Button>
  )
}

/** Beside a problem whose reason may be that the plan is used up. */
export function PlansWhenUsedUp({ kind, className }: { kind: Allowance['kind']; className?: string }) {
  const own = useAllowance().data?.allowances.find((one) => one.kind === kind)
  return own && isUsedUp(own) ? <PlanOffers kind={kind} className={className} /> : null
}

/** How often what is left is read again without a reason of its own: listening counts, and the other program may too. */
const LOOK_AGAIN = 60_000

/**
 * What is left, in one line that is always in sight. Read again after every answer. Pressing it shows the rest.
 * Nothing while it is not known, so that no number is ever a guess.
 */
export function UsageLine({ onOpen = () => update({ view: 'usage' }), className }: { onOpen?: () => void; className?: string }) {
  const { data: access } = useQuery({ queryKey: ALLOWANCE, queryFn: readAllowance, refetchOnMount: 'always', refetchInterval: LOOK_AGAIN })
  const { activity } = useChat()
  const before = useRef(activity)
  useEffect(() => {
    if (before.current !== 'idle' && activity === 'idle') void queryClient.invalidateQueries({ queryKey: ALLOWANCE })
    before.current = activity
  }, [activity])
  if (!access) return null
  const tracker = describeTracker(access.allowances)
  const tones = access.allowances.map(allowanceTone)
  const tone = tones.includes('danger') ? 'text-danger' : tones.includes('warning') ? 'text-warning' : 'text-muted'
  return (
    <button
      type="button"
      title="See your plan and what you have used"
      onClick={onOpen}
      className={cn('block min-h-7 max-w-full rounded-control px-1 text-left text-xs tabular-nums hover:underline pointer-coarse:min-h-11', tone, className)}
    >
      {access.source === 'NONE' ? 'No plan yet' : tracker ? `Left: ${tracker}` : 'No limits'}
    </button>
  )
}

const LOOK_FOR_PAYMENT = 5_000

/**
 * In the place of an answer that the plan no longer covers: what can be bought, and the way there. The payment itself is in
 * the browser, because the window of Razorpay may not run inside a program. `onCovered` is called once when there is
 * something left again, so that the person goes on where they were. The message above it says when the plan starts anew.
 */
export function PlanOffers({ kind, onCovered, className }: { kind?: Allowance['kind']; onCovered?: () => void; className?: string }) {
  const site = usePublicSite()
  const own = useQuery({ queryKey: ALLOWANCE, queryFn: readAllowance, refetchOnMount: 'always', refetchInterval: LOOK_FOR_PAYMENT }).data
  const asked = own?.allowances.filter((one) => kind === undefined || one.kind === kind) ?? []
  const isShort = own ? own.source === 'NONE' || asked.some(isUsedUp) : null
  const wasShort = useRef(false)
  useEffect(() => {
    if (isShort) wasShort.current = true
    else if (isShort === false && wasShort.current) {
      wasShort.current = false
      onCovered?.()
    }
  }, [isShort, onCovered])

  const address = site.data?.website_url
  const plans = site.data?.products.find(({ product }) => product === OWN_PRODUCT)?.plans.filter(({ is_free }) => !is_free) ?? []
  // Without payment on the website somebody starts the plan after the money has arrived.
  const isOrdered = site.data?.online_payment === 'OFF'
  if (site.isPending) {
    return (
      <div aria-hidden className={cn('space-y-2', className)}>
        <Skeleton className="h-16" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    )
  }
  if (site.isError) return <PlansLink variant="primary" className={className} />
  return (
    <section aria-label="Plans" className={cn('space-y-3', className)}>
      {address && plans.length > 0 ? (
        <>
          <ul className="space-y-2">
            {plans.map((plan) => (
              <Offer key={plan.id} plan={plan} address={address} isMain={plan.is_recommended || plans.length === 1} action={isOrdered ? 'Order' : 'Buy'} />
            ))}
          </ul>
          <p className="text-sm text-muted">
            {isOrdered
              ? 'You order in your browser, and see there how to pay. Party goes on here as soon as your plan has started.'
              : 'You pay in your browser. Then come back: Party notices it and goes on here.'}
          </p>
        </>
      ) : (
        <p className="text-sm">No plan can be bought at the moment.</p>
      )}
    </section>
  )
}

function Offer({ plan, address, isMain, action }: { plan: Plan; address: string; isMain: boolean; action: 'Buy' | 'Order' }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border p-3">
      <div className="min-w-40 flex-1">
        <p className="font-semibold">
          {plan.name}, {formatPrice(plan.price)} <span className="font-normal text-muted">{periodOfPlan(plan)}</span>
        </p>
        <p className="text-sm text-muted">{limitsInWords(plan)}</p>
      </div>
      <Button asChild variant={isMain ? 'primary' : 'secondary'}>
        <a href={`${address}/pricing?plan=${plan.id}`} target="_blank" rel="noopener noreferrer" aria-label={`${action} ${plan.name}`}>
          {action}
          <ExternalLink aria-hidden />
        </a>
      </Button>
    </li>
  )
}

const ABOUT: Record<ProductAccess['source'], (plan: string) => string> = {
  ADMINISTRATOR: () => 'You are an administrator, so nothing is limited.',
  FREE_FOR_ALL: () => 'Everything is free for everybody at the moment.',
  GIVEN: () => 'An administrator has lifted your limits.',
  PAID: (plan) => plan,
  FREE: (plan) => plan,
  NONE: () => 'You have no plan for this program yet.',
}

export function PlanSummary({ className }: { className?: string }) {
  const { data: access, isPending } = useAllowance()
  if (isPending) {
    return (
      <div aria-hidden className={cn('space-y-3', className)}>
        <Skeleton className="h-6 w-2/5" />
        <Skeleton className="h-2.5" />
        <Skeleton className="h-2.5" />
      </div>
    )
  }
  // What went wrong with the server is said by the usage below.
  if (!access) return null
  const isLimited = access.allowances.some(({ limit }) => limit !== null)
  const period = periodOf(access)
  return (
    <section aria-label="Your plan" className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 className="text-lg font-semibold">{ABOUT[access.source](access.plan_name ?? 'Your plan')}</h2>
          {isLimited && period && <p className="text-sm text-muted">{period}</p>}
        </div>
        {canBuy(access) && <PlansLink variant={access.allowances.some(isUsedUp) ? 'primary' : 'secondary'} />}
      </div>
      {isLimited && access.source !== 'NONE' && <Allowances access={access} product={PRODUCT_NAMES[OWN_PRODUCT]} />}
    </section>
  )
}
