/** What the plan still allows in this program, and the way to more. Prices are on the website, which an administrator fills in. */
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { platform } from '@platform'
import { Allowances, periodOf } from '@ui/allowances'
import { Button } from '@ui/button'
import { isUsedUp, PRODUCT_NAMES, type Allowance, type ProductAccess } from '@ui/lib/allowance'
import { cn } from '@ui/lib/utils'
import { Skeleton } from '@ui/skeleton'
import { api, ApiError } from '@/api/client'
import { ALLOWANCE, useConfig } from './query'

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
  return own && isUsedUp(own) ? <PlansLink size="sm" className={className} /> : null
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
      {isLimited && access.source !== 'NONE' && <Allowances access={access} product={PRODUCT_NAMES[platform.kind === 'desktop' ? 'DESKTOP' : 'EXTENSION']} />}
    </section>
  )
}
