import type { Schema } from '@quickassist/shared-types'
import { BarChart, type Bucket } from '@/components/bar-chart'
import { formatMoney, formatNumber } from '@/lib/format'
import type { UsageSummary } from './api'

type Totals = Schema<'UsageTotals'>

/** Longer periods are drawn by month, because a bar for each day would be too thin to read. */
const MOST_DAYS = 92
const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const dayLabel = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const monthLabel = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** One bucket for every day or month of the period, including the ones without requests. */
export function toBuckets(summary: UsageSummary, of: (totals: Totals) => number): Bucket[] {
  const inZone = new Intl.DateTimeFormat('en-CA', {
    timeZone: summary.timezone,
    dateStyle: 'short',
  })
  const first = utc(inZone.format(new Date(summary.since)))
  const last = utc(inZone.format(new Date(summary.until)))
  const byMonth = (last.getTime() - first.getTime()) / 86_400_000 > MOST_DAYS
  const buckets = new Map<string, Bucket>()
  for (const day = first; day <= last; day.setUTCDate(day.getUTCDate() + 1)) {
    const key = day.toISOString().slice(0, byMonth ? 7 : 10)
    if (!buckets.has(key))
      buckets.set(key, {
        key,
        label: (byMonth ? monthLabel : dayLabel).format(day),
        value: 0,
      })
  }
  for (const { day, totals } of summary.by_day) {
    const bucket = buckets.get(byMonth ? day.slice(0, 7) : day)
    if (bucket) bucket.value += of(totals)
  }
  return [...buckets.values()]
}

const NOTHING = 'Nothing to draw in this period.'

export function SpendingChart({ summary }: { summary: UsageSummary }) {
  return (
    <BarChart
      name="Show in the chart"
      first="cost"
      measures={{
        cost: {
          label: 'Estimated cost',
          buckets: toBuckets(summary, (totals) => Number(totals.estimated_cost)),
          show: (value) => formatMoney(value),
          empty: 'No request in this period has a known cost.',
        },
        requests: {
          label: 'Requests',
          buckets: toBuckets(summary, (totals) => totals.requests),
          show: formatNumber,
          empty: NOTHING,
        },
        tokens: {
          label: 'Tokens',
          buckets: toBuckets(summary, (totals) => totals.total_tokens),
          show: formatNumber,
          empty: NOTHING,
        },
      }}
    />
  )
}
