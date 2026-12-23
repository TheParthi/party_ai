import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { countOf, formatDay, formatMoney, formatNumber } from '@ui/lib/format'
import { Meter, type MeterTone } from '@ui/meter'
import { LoadingNote, Skeleton } from '@ui/skeleton'
import { ErrorState } from '@ui/states'
import { StatusBadge } from '@ui/status-badge'
import { api } from '@/api/client'
import { ViewPage } from '../header'
import { USAGE } from '../query'

type Usage = Schema<'OwnUsage'>
type Budget = Schema<'OwnBudget'>

/** What the user has used this month, and what is left of the budgets that can stop an answer. */
export default function UsageView() {
  return (
    <ViewPage title="Usage">
      <UsageFigures />
    </ViewPage>
  )
}

export const useUsage = () => useQuery({ queryKey: USAGE, queryFn: () => api.get<Usage>('/assistant/usage'), refetchOnMount: 'always' })

export function UsageFigures() {
  const usage = useUsage()
  return (
    <>
      {usage.isPending && <Loading />}
      {usage.isError && !usage.data && (
        <ErrorState title="Your usage could not be loaded" error={usage.error} onRetry={() => void usage.refetch()} retrying={usage.isFetching} />
      )}
      {usage.data && <Figures usage={usage.data} />}
    </>
  )
}

function Figures({ usage: { since, currency, totals, by_model, budgets } }: { usage: Usage }) {
  const money = (value: string | number) => formatMoney(value, currency)
  return (
    <div className="space-y-8">
      <section aria-label="This month" className="space-y-1">
        <h2 className="text-poster">{totals.requests === 0 ? 'Nothing used yet this month' : `About ${money(totals.estimated_cost)} this month`}</h2>
        <p className="max-w-prose text-sm text-muted">
          {totals.requests === 0
            ? `Your questions since ${formatDay(since)} will be counted here, from this computer and from the browser together.`
            : `${countOf(totals.requests, 'request')} and ${formatNumber(totals.total_tokens)} tokens since ${formatDay(since)}, from this computer and from the browser together. The cost is an estimate.`}
        </p>
        {totals.requests_without_cost > 0 && (
          <p className="text-sm text-muted">The cost of {countOf(totals.requests_without_cost, 'request')} is not known and not included.</p>
        )}
      </section>

      <section aria-label="Budgets" className={budgets.length ? 'space-y-5' : 'space-y-1.5'}>
        <h2 className="text-lg font-semibold">Budgets</h2>
        {budgets.length === 0 ? (
          <p className="max-w-prose text-sm text-muted">No budget is set for your account. An administrator can set one in the console, under Usage & Billing.</p>
        ) : (
          budgets.map((budget) => <BudgetLine key={`${budget.scope} ${budget.period}`} budget={budget} />)
        )}
      </section>

      {by_model.length > 0 && (
        <section aria-label="By model">
          <h2 className="pb-2 text-lg font-semibold">By model</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted">
                <th className="py-2 pr-3 font-normal">Model</th>
                <th className="py-2 pr-3 text-right font-normal">Requests</th>
                <th className="py-2 text-right font-normal">Cost</th>
              </tr>
            </thead>
            <tbody>
              {by_model.map(({ id, name, totals: own }) => (
                <tr key={id ?? name} className="border-b last:border-0">
                  <th scope="row" className="py-2 pr-3 text-left font-normal wrap-anywhere">
                    {name}
                  </th>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(own.requests)}</td>
                  <td className="py-2 text-right tabular-nums">{money(own.estimated_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

const PERIOD = { DAILY: 'today', MONTHLY: 'this month' } satisfies Record<Budget['period'], string>
const TONE: Record<Budget['state'], MeterTone> = { OK: 'normal', WARNING: 'warning', EXHAUSTED: 'danger' }

function BudgetLine({ budget }: { budget: Budget }) {
  const money = (value: string | number) => formatMoney(value, budget.currency)
  const name = `${budget.scope === 'GLOBAL' ? 'Everyone' : 'You'}, ${PERIOD[budget.period]}`
  const reading = `${money(budget.used)} of ${money(budget.amount)} used`
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <h3 className="font-medium">{name}</h3>
        <p className="tabular-nums">{reading}</p>
      </div>
      <Meter
        label={name}
        valueText={reading}
        value={Number(budget.used)}
        reserved={Number(budget.reserved)}
        max={Number(budget.amount)}
        threshold={budget.warning_threshold_percent}
        tone={TONE[budget.state]}
      />
      {budget.state === 'EXHAUSTED' ? (
        <StatusBadge tone="danger" className="items-start whitespace-normal">
          Used up. New questions are refused until {formatDay(budget.resets_at)}, unless an administrator raises it.
        </StatusBadge>
      ) : (
        <p className="text-sm text-muted">
          {money(budget.remaining)} left until {formatDay(budget.resets_at)}
        </p>
      )}
    </div>
  )
}

function Loading() {
  return (
    <div className="space-y-5">
      <LoadingNote>Loading your usage</LoadingNote>
      <Skeleton className="h-8 w-3/5" />
      <Skeleton className="w-4/5" />
      <Skeleton className="h-2.5" />
    </div>
  )
}
