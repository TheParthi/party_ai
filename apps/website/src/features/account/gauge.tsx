/** What is left, counted in strokes. A full row is a new period, a row without light is used up. */
import { cn } from '@quickassist/ui/lib/utils'
import { isLow, isUsedUp, KIND_NAMES, leftOf, usedInWords } from './amounts'
import type { Allowance } from './api'

/** Small limits have a stroke for each answer. Larger ones are divided into this many. */
const STROKES = 40
const ONE_EACH = 30

export function strokesOf(allowance: Allowance) {
  const left = leftOf(allowance)
  if (allowance.limit === null || left === null) return { total: STROKES, lit: STROKES }
  const { kind, limit, used } = allowance
  const size = kind === 'AUDIO' ? Math.ceil(limit / 60) : limit
  const total = size > 0 && size <= ONE_EACH ? size : STROKES
  // Rounded down like the number above it: three minutes and a half are three strokes.
  const lit = limit > 0 ? Math.floor((left * total) / limit) : 0
  // One answer left must not look like none, nor one used like nothing used.
  return { total, lit: left === 0 ? 0 : used > 0 ? Math.min(Math.max(lit, 1), total - 1) : total }
}

export function Gauge({ allowance }: { allowance: Allowance }) {
  const { total, lit } = strokesOf(allowance)
  const endless = allowance.limit === null
  const tone = isLow(allowance) ? 'bg-warning-fill' : 'bg-signal'
  return (
    <div
      {...(endless
        ? { role: 'img', 'aria-label': `${KIND_NAMES[allowance.kind].title}: no limit` }
        : {
            role: 'meter',
            'aria-label': `${KIND_NAMES[allowance.kind].title} used`,
            'aria-valuemin': 0,
            'aria-valuemax': allowance.limit!,
            'aria-valuenow': Math.min(allowance.used, allowance.limit!),
            'aria-valuetext': usedInWords(allowance),
          })}
      className={cn('flex h-9 items-end gap-[3px]', endless && 'mask-r-from-30% mask-r-to-100%')}
    >
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          className={cn(
            'max-w-3 flex-1 rounded-[1.5px]',
            index < lit ? `h-full ${tone}` : cn('h-2.5', isUsedUp(allowance) ? 'bg-danger/70' : 'bg-control/60'),
          )}
        />
      ))}
    </div>
  )
}
