import { cn } from '@/lib/utils'

export type MeterTone = 'normal' | 'warning' | 'danger'

type MeterProps = {
  /** What is measured, for screen readers. */
  label: string
  /** The reading in words, such as "₹87.70 of ₹500.00 used". */
  valueText: string
  value: number
  max: number
  /** Held for work that is still running. Drawn after the value. */
  reserved?: number
  /** Percent of the maximum where a warning starts. Drawn as a tick. */
  threshold?: number
  /** Percent of the period that has passed. Drawn as a line across the whole track. */
  marker?: number
  tone?: MeterTone
  size?: 'sm' | 'lg'
  className?: string
}

export const METER_FILL: Record<MeterTone, string> = {
  normal: 'bg-signal',
  warning: 'bg-warning-fill',
  danger: 'bg-danger',
}
const clamp = (value: number) => Math.min(100, Math.max(0, value))

/** How much of a limit is used. What is left is a row of dots, so an unused limit does not look broken. */
export function Meter(props: MeterProps) {
  const { label, valueText, value, max, reserved = 0, threshold, marker, tone = 'normal', size = 'sm', className } = props
  const used = max > 0 ? clamp((value / max) * 100) : 0
  const held = max > 0 ? clamp(((value + reserved) / max) * 100) - used : 0
  const large = size === 'lg'
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={valueText}
      className={cn('relative w-full', large ? 'h-10' : 'h-2.5', className)}
    >
      <div className="absolute inset-0 flex">
        {used > 0 && (
          <div
            className={cn('h-full shrink-0 border-r-3 border-ink', METER_FILL[tone], large && 'rounded-l-control')}
            style={{ width: `max(${used}%, 6px)` }}
          />
        )}
        {held > 0 && (
          <div
            className="h-full shrink-0 border-r border-ink bg-[repeating-linear-gradient(-45deg,var(--ink)_0_1px,transparent_1px_6px)]"
            style={{ width: `${held}%` }}
          />
        )}
        <div className="h-full flex-1 bg-dotted-track" />
      </div>
      {threshold !== undefined && <Line at={threshold} className="bg-warning" />}
      {marker !== undefined && <Line at={marker} className="-top-1.5 bg-ink" />}
    </div>
  )
}

function Line({ at, className }: { at: number; className: string }) {
  return <div aria-hidden className={cn('absolute inset-y-0 w-0.5 ring-1 ring-sheet', className)} style={{ left: `${clamp(at)}%` }} />
}
