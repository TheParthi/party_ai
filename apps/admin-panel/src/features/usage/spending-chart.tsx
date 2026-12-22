import { useState } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { UsageSummary } from './api'

type Totals = Schema<'UsageTotals'>
export type Bucket = { key: string; label: string; value: number }

const MEASURES = {
  cost: { label: 'Estimated cost', of: (totals: Totals) => Number(totals.estimated_cost), show: (value: number) => formatMoney(value) },
  requests: { label: 'Requests', of: (totals: Totals) => totals.requests, show: formatNumber },
  tokens: { label: 'Tokens', of: (totals: Totals) => totals.total_tokens, show: formatNumber },
}
type Measure = keyof typeof MEASURES

/** Longer periods are drawn by month, because a bar for each day would be too thin to read. */
const MOST_DAYS = 92
const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const dayLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })

/** One bucket for every day or month of the period, including the ones without requests. */
export function toBuckets(summary: UsageSummary, of: (totals: Totals) => number): Bucket[] {
  const inZone = new Intl.DateTimeFormat('en-CA', { timeZone: summary.timezone, dateStyle: 'short' })
  const first = utc(inZone.format(new Date(summary.since)))
  const last = utc(inZone.format(new Date(summary.until)))
  const byMonth = (last.getTime() - first.getTime()) / 86_400_000 > MOST_DAYS
  const buckets = new Map<string, Bucket>()
  for (const day = first; day <= last; day.setUTCDate(day.getUTCDate() + 1)) {
    const key = day.toISOString().slice(0, byMonth ? 7 : 10)
    if (!buckets.has(key)) buckets.set(key, { key, label: (byMonth ? monthLabel : dayLabel).format(day), value: 0 })
  }
  for (const { day, totals } of summary.by_day) {
    const bucket = buckets.get(byMonth ? day.slice(0, 7) : day)
    if (bucket) bucket.value += of(totals)
  }
  return [...buckets.values()]
}

export function SpendingChart({ summary }: { summary: UsageSummary }) {
  const [measure, setMeasure] = useState<Measure>('cost')
  const [asTable, setAsTable] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const { label, of, show } = MEASURES[measure]
  const buckets = toBuckets(summary, of)
  const highest = Math.max(...buckets.map((bucket) => bucket.value))
  const shown = active === null ? undefined : buckets[active]
  const peak = buckets.find((bucket) => bucket.value === highest)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select
          aria-label="Show in the chart"
          value={measure}
          onValueChange={(next) => next && setMeasure(next)}
          options={(Object.keys(MEASURES) as Measure[]).map((value) => ({ value, label: MEASURES[value].label }))}
          className="w-44"
        />
        <Button variant="ghost" size="sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show as chart' : 'Show as table'}
        </Button>
      </div>
      {asTable ? (
        <table className="w-full max-w-md text-sm">
          <caption className="sr-only">{label}</caption>
          <tbody>
            {buckets
              .filter((bucket) => bucket.value > 0)
              .map((bucket) => (
                <tr key={bucket.key} className="border-b">
                  <th scope="row" className="py-2 text-left font-normal">
                    {bucket.label}
                  </th>
                  <td className="py-2 text-right tabular-nums">{show(bucket.value)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ) : highest === 0 ? (
        <div className="space-y-2">
          <div aria-hidden className="h-24 bg-dotted-track" />
          <p className="text-sm text-muted">
            {measure === 'cost' ? 'No request in this period has a known cost.' : 'Nothing to draw in this period.'}
          </p>
        </div>
      ) : (
        <figure className="space-y-1.5">
          <figcaption className="text-sm" aria-live="polite">
            {shown ? (
              <>
                <span className="font-semibold tabular-nums">{show(shown.value)}</span> on {shown.label}
              </>
            ) : (
              <span className="text-muted">
                Highest: {show(highest)} on {peak?.label}
              </span>
            )}
          </figcaption>
          <div
            role="group"
            aria-label={`${label}. Use the arrow keys to read each bar.`}
            tabIndex={0}
            className="flex h-44 items-stretch border-b border-control"
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onFocus={() => setActive((now) => now ?? buckets.length - 1)}
            onKeyDown={(event) => {
              const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
              if (!step) return
              event.preventDefault()
              setActive((now) => Math.min(Math.max((now ?? buckets.length) + step, 0), buckets.length - 1))
            }}
          >
            {buckets.map((bucket, index) => (
              <div
                key={bucket.key}
                // The whole column reacts, so a thin or empty bar is easy to reach.
                onPointerEnter={() => setActive(index)}
                onPointerDown={() => setActive(index)}
                className={cn('flex min-w-0 flex-1 items-end justify-center px-px', active === index && 'bg-sunken')}
              >
                {bucket.value > 0 && (
                  <div
                    className="w-full max-w-6 rounded-t-sm border-t-2 border-ink bg-signal"
                    style={{ height: `max(${(bucket.value / highest) * 100}%, 3px)` }}
                  />
                )}
              </div>
            ))}
          </div>
          <div aria-hidden className="flex justify-between text-xs text-muted">
            <span>{buckets[0]?.label}</span>
            {buckets.length > 1 && <span>{buckets.at(-1)?.label}</span>}
          </div>
        </figure>
      )}
    </div>
  )
}
