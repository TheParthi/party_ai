import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { Schema } from '@quickassist/shared-types'
import { describeMoment } from '@quickassist/ui/lib/allowance'
import { Meter, METER_FILL, type MeterTone } from '@/components/ui/meter'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatDay, formatMoney, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

const DAY = 86_400_000
const TONE: Record<Schema<'BudgetState'>, MeterTone> = {
  OK: 'normal',
  WARNING: 'warning',
  EXHAUSTED: 'danger',
}

type BudgetPanelProps = {
  budget: Schema<'BudgetStatus'> | null
  month: Schema<'MonthUsage'>
  /** When the figures were read, in milliseconds. */
  now: number
}

/** The answer an administrator comes for: how much money is left, and is that enough for the month? */
export function BudgetPanel({ budget, month, now }: BudgetPanelProps) {
  if (!budget) return <NoBudget month={month} />

  const start = Date.parse(month.since)
  const end = Date.parse(budget.resets_at)
  const passed = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100))
  const today = Math.min(Math.floor((now - start) / DAY) + 1, Math.round((end - start) / DAY))
  const money = (value: string | number) => formatMoney(value, budget.currency)
  const [used, reserved, amount] = [Number(budget.used), Number(budget.reserved), Number(budget.amount)]
  const usedShare = formatPercent(used, amount)
  const resets = formatDay(budget.resets_at)

  return (
    <section aria-label="Monthly budget" className="space-y-5">
      <Headline>
        {budget.state === 'EXHAUSTED' ? 'The monthly budget is used up' : `${money(budget.remaining)} left until ${resets}`}
      </Headline>
      <div className="space-y-3">
        <div aria-hidden className="relative h-5 text-xs font-medium">
          <span
            className="absolute whitespace-nowrap"
            style={{ left: `${passed}%`, transform: `translateX(-${passed}%)` }}
          >
            Today
          </span>
        </div>
        <Meter
          size="lg"
          label="Monthly budget"
          valueText={`${money(used)} of ${money(amount)} used`}
          value={used}
          reserved={reserved}
          max={amount}
          threshold={budget.warning_threshold_percent}
          marker={passed}
          tone={TONE[budget.state]}
        />
        <ul className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
          <Key mark={cn('border-r-3 border-ink', METER_FILL[TONE[budget.state]])}>{money(used)} used</Key>
          {reserved > 0 && (
            <Key mark="border-r border-ink bg-[repeating-linear-gradient(-45deg,var(--ink)_0_1px,transparent_1px_4px)]">
              {money(reserved)} held for running requests
            </Key>
          )}
          <Key mark="w-0.5 bg-warning">Warning at {budget.warning_threshold_percent}%</Key>
          <li className="font-medium sm:ml-auto">{money(amount)} limit</li>
        </ul>
      </div>
      {budget.state === 'EXHAUSTED' && (
        <StatusBadge tone="danger" className="items-start whitespace-normal">
          New AI requests are refused until {resets}, unless the limit is raised.
        </StatusBadge>
      )}
      {budget.state === 'WARNING' && (
        <StatusBadge tone="warning" className="items-start whitespace-normal">
          {usedShare} of the budget is used, which is past the warning level.
        </StatusBadge>
      )}
      {budget.runs_out_at && budget.state !== 'EXHAUSTED' && (
        <StatusBadge tone="warning" className="items-start whitespace-normal">
          At this pace the budget is used up {describeMoment(budget.runs_out_at)}.
        </StatusBadge>
      )}
      <p className="max-w-prose text-sm text-muted">
        {used > 0
          ? `Day ${today} of the month: ${Math.round(passed)}% of the time has passed and ${usedShare} of the money is used. The used amount is an estimate with a safety margin on top.`
          : 'Nothing has been spent this month.'}
      </p>
    </section>
  )
}

function NoBudget({ month }: { month: Schema<'MonthUsage'> }) {
  const spent = Number(month.estimated_cost)
  return (
    <section aria-label="Monthly budget" className="space-y-5">
      <Headline>No monthly budget is set</Headline>
      <div aria-hidden className="h-10 bg-dotted-track" />
      <p className="max-w-prose text-sm text-muted">
        {spent > 0
          ? `About ${formatMoney(spent, month.currency)} has been spent since ${formatDay(month.since)}, and nothing stops it from growing. `
          : 'Nothing has been spent this month, but nothing would stop spending either. '}
        A limit is set on the{' '}
        <Link to="/usage" className="text-ink underline underline-offset-2">
          Usage & Billing
        </Link>{' '}
        page.
      </p>
    </section>
  )
}

function Headline({ children }: { children: ReactNode }) {
  return <h2 className="text-display font-semibold [font-stretch:88%]">{children}</h2>
}

function Key({ mark, children }: { mark: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={cn('inline-block size-3.5', mark)} />
      {children}
    </li>
  )
}
