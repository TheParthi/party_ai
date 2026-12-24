import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export type Bucket = { key: string; label: string; value: number }
export type Measure = {
  label: string
  /** One bar for each day or month, without gaps. */
  buckets: Bucket[]
  show: (value: number) => string
  /** Said when every value is zero. */
  empty: string
}

type BarChartProps<Name extends string> = {
  measures: Record<Name, Measure>
  first: NoInfer<Name>
  name: string
}

/** One measure over time. The arrow keys read each bar, and the same numbers are there as a table. */
export function BarChart<Name extends string>({ measures, first, name }: BarChartProps<Name>) {
  const [chosen, setChosen] = useState<Name>(first)
  const [asTable, setAsTable] = useState(false)
  const [active, setActive] = useState<number | null>(null)
  const { label, buckets, show, empty } = measures[chosen]
  const highest = Math.max(...buckets.map((bucket) => bucket.value))
  const shown = active === null ? undefined : buckets[active]
  const peak = buckets.find((bucket) => bucket.value === highest)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select
          aria-label={name}
          value={chosen}
          onValueChange={(next) => next && setChosen(next)}
          options={(Object.keys(measures) as Name[]).map((value) => ({
            value,
            label: measures[value].label,
          }))}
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
          <p className="text-sm text-muted">{empty}</p>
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
                    style={{
                      height: `max(${(bucket.value / highest) * 100}%, 3px)`,
                    }}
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
