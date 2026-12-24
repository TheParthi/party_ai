import type { Schema } from '@quickassist/shared-types'
import { describeMoment } from '@quickassist/ui/lib/allowance'
import { Meter, type MeterTone } from '@/components/ui/meter'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatDay, formatMoney } from '@/lib/format'
import type { Budget } from './api'

const TONE: Record<Schema<'BudgetState'>, MeterTone> = {
  OK: 'normal',
  WARNING: 'warning',
  EXHAUSTED: 'danger',
}
const PERIOD = { DAILY: 'today', MONTHLY: 'this month' } as const

function nameOf(budget: Budget) {
  if (budget.scope === 'GLOBAL') return `Everyone together, ${PERIOD[budget.period]}`
  if (budget.scope === 'USER') return `${budget.user_email}, ${PERIOD[budget.period]}`
  return `Each user, ${budget.period === 'DAILY' ? 'a day' : 'a month'}`
}

export function BudgetList({ budgets }: { budgets: Budget[] }) {
  return (
    <ul className="border-t">
      {budgets.map((budget) => (
        <li key={budget.id} className="border-b py-4 text-sm">
          <BudgetRow budget={budget} />
        </li>
      ))}
    </ul>
  )
}

function BudgetRow({ budget }: { budget: Budget }) {
  const money = (value: string | number) => formatMoney(value, budget.currency)
  const name = nameOf(budget)
  const { status } = budget
  const heading = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h3 className="font-medium wrap-anywhere">{name}</h3>
      {!budget.is_enabled ? (
        <StatusBadge tone="neutral">Turned off</StatusBadge>
      ) : status ? (
        <span className="font-semibold tabular-nums">
          {status.state === 'EXHAUSTED' ? 'Used up' : `${money(status.remaining)} left`}
        </span>
      ) : (
        <span className="font-semibold tabular-nums">{money(budget.amount)}</span>
      )}
    </div>
  )
  if (!budget.is_enabled) return heading
  if (!status) {
    return (
      <>
        {heading}
        <p className="text-muted">Applies to every user without a limit of their own.</p>
      </>
    )
  }
  const reserved = Number(status.reserved)
  return (
    <div className="space-y-2.5">
      {heading}
      <Meter
        label={name}
        valueText={`${money(status.used)} of ${money(status.amount)} used`}
        value={Number(status.used)}
        reserved={reserved}
        max={Number(status.amount)}
        threshold={status.warning_threshold_percent}
        tone={TONE[status.state]}
      />
      <p className="text-muted">
        {money(status.used)} of {money(status.amount)} used
        {reserved > 0 && `, ${money(reserved)} held for running requests`}. Starts again on{' '}
        {formatDay(status.resets_at)}.
        {status.runs_out_at &&
          status.state !== 'EXHAUSTED' &&
          ` At this pace used up ${describeMoment(status.runs_out_at)}.`}
      </p>
      {status.state === 'WARNING' && (
        <StatusBadge tone="warning" className="items-start whitespace-normal">
          Past the warning level of {status.warning_threshold_percent}%.
        </StatusBadge>
      )}
      {status.state === 'EXHAUSTED' && (
        <StatusBadge tone="danger" className="items-start whitespace-normal">
          New requests are refused until {formatDay(status.resets_at)}, unless you raise the limit.
        </StatusBadge>
      )}
    </div>
  )
}
