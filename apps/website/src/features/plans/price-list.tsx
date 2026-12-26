/** The plans of both products: two lists next to each other, each with its own prices. */
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { cn } from '@quickassist/ui/lib/utils'
import { Problem } from '@/components/problem'
import { PRODUCTS, useSite, type Plan, type Product, type PublicProduct } from '../site/api'
import { formatPrice, limitsOf, periodOf } from '@quickassist/ui/lib/plans'
import { PlanAction } from './plan-action'

export function PriceList({ onChoose }: { onChoose?: (plan: Plan) => void }) {
  const { data, error, refetch, isFetching } = useSite()
  if (error && !data) {
    return (
      <Problem
        title="The prices could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    )
  }
  return (
    <div className="grid gap-x-10 gap-y-14 lg:grid-cols-2 xl:gap-x-24">
      {!data && <LoadingNote>Loading the prices</LoadingNote>}
      {(Object.keys(PRODUCTS) as Product[]).map((product) => {
        const offer = data?.products.find((one) => one.product === product)
        return (
          <section key={product} aria-label={`Prices of the ${PRODUCTS[product].name}`}>
            <header className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4">
              <h3 className="type-figure">{PRODUCTS[product].name}</h3>
              <p className="text-muted">{PRODUCTS[product].runs}</p>
            </header>
            {data ? <Plans offer={offer} onChoose={onChoose} /> : <Waiting />}
          </section>
        )
      })}
    </div>
  )
}

function Plans({ offer, onChoose }: { offer?: PublicProduct; onChoose?: (plan: Plan) => void }) {
  if (offer?.free_for_all) return <FreeForAll />
  if (!offer?.plans.length) {
    return <p className="border-y py-6">There is no plan for this at the moment. Please look again later.</p>
  }
  const onlyFree = offer.plans.every((plan) => plan.is_free)
  return (
    <>
      <ul className="border-b">
        {offer.plans.map((plan) => (
          <PlanRow key={plan.id} plan={plan} onChoose={onChoose} />
        ))}
      </ul>
      {onlyFree && (
        <p className="mt-4 max-w-md text-muted">There is nothing to buy here at the moment. Free is the whole offer.</p>
      )}
    </>
  )
}

function PlanRow({ plan, onChoose }: { plan: Plan; onChoose?: (plan: Plan) => void }) {
  const chosen = plan.is_recommended
  return (
    <li
      className={cn(
        'border-t py-6',
        // The recommended plan is the selected line of the list.
        chosen && '-mx-4 border-transparent bg-selection px-4 py-7 sm:-mx-6 sm:px-6 [&+li]:border-transparent',
      )}
    >
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <h4 className="text-xl font-semibold wrap-anywhere">{plan.name}</h4>
          {plan.description && (
            <p className={cn('text-sm', chosen ? 'text-selection-muted' : 'text-muted')}>{plan.description}</p>
          )}
        </div>
        <p className="shrink-0 text-right">
          <span className="block type-figure">{formatPrice(plan.price)}</span>
          <span className={cn('text-sm', chosen ? 'text-selection-muted' : 'text-muted')}>{periodOf(plan)}</span>
        </p>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-x-4">
        {limitsOf(plan).map(({ amount, unit }) => (
          <div key={unit} className="flex flex-col-reverse justify-end">
            <dt className={cn('text-sm leading-snug', chosen ? 'text-selection-muted' : 'text-muted')}>{unit}</dt>
            <dd className="text-lg font-semibold tabular-nums">{amount}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex min-h-12 items-center">
        <PlanAction plan={plan} onChoose={onChoose} />
      </div>
    </li>
  )
}

/** A product that costs nobody anything for now. Its plans would only confuse. */
function FreeForAll() {
  return (
    <div className="-mx-4 bg-selection px-4 py-7 sm:-mx-6 sm:px-6">
      <p className="flex items-start justify-between gap-6">
        <span className="text-xl font-semibold">Free for everybody</span>
        <span className="type-figure">₹0</span>
      </p>
      <p className="mt-3 max-w-md">
        At the moment this product has no price and no limit: text, pictures and listening are open to every account.
      </p>
    </div>
  )
}

/** As high as three plans, so that nothing moves when they arrive. */
function Waiting() {
  return (
    <div aria-hidden className="border-b">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex h-[15.25rem] flex-col justify-between border-t py-6">
          <div className="flex justify-between">
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-14 w-28" />
          </div>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-6 w-28" />
        </div>
      ))}
    </div>
  )
}
