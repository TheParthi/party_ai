import { Meter } from './meter'
import { formatDay } from './lib/format'
import {
  allowanceTone,
  describeAllowance,
  describeMoment,
  isUsedUp,
  KIND_NAMES,
  type ProductAccess,
} from './lib/allowance'

/** "Until 23 January" for a bought plan, "Starts again on 11 January" for the free one. Nothing where nothing is limited. */
export function periodOf({ source, renews_at, ends_at, allowances }: ProductAccess) {
  if (source === 'ADMINISTRATOR' || source === 'FREE_FOR_ALL') return null
  if (ends_at) return `Until ${formatDay(ends_at)}`
  const isLimited = allowances.some(({ limit }) => limit !== null)
  return isLimited && renews_at ? `Starts again on ${formatDay(renews_at)}` : null
}

/** What one person used of one product, and when it runs out at their pace. */
export function Allowances({ access, product }: { access: ProductAccess; product: string }) {
  return (
    <dl className="space-y-3 text-sm">
      {access.allowances.map((allowance) => {
        const name = KIND_NAMES[allowance.kind]
        const reading = describeAllowance(allowance)
        return (
          <div key={allowance.kind} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt>{name}</dt>
              <dd className="tabular-nums">{reading}</dd>
            </div>
            {allowance.limit !== null && (
              <Meter
                label={`${product}, ${name.toLowerCase()}`}
                valueText={`${reading} used`}
                value={allowance.used}
                max={allowance.limit}
                tone={allowanceTone(allowance)}
              />
            )}
            {isUsedUp(allowance) ? (
              <p className="text-xs text-danger">Used up</p>
            ) : (
              allowance.runs_out_at && (
                <p className="text-xs text-muted">At this pace used up {describeMoment(allowance.runs_out_at)}</p>
              )
            )}
          </div>
        )
      })}
    </dl>
  )
}
