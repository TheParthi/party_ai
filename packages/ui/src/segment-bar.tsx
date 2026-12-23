import { formatNumber, formatPercent } from './lib/format'
import { cn } from './lib/utils'

export type Segment = {
  label: string
  value: number
  /** A background class. State colours only for states. */
  color: string
  /** What this part means, when the name alone does not say it. */
  note?: string
}

/** One total split into parts, with the exact figures listed under it. Parts of zero are listed, not drawn. */
export function SegmentBar({ label, segments }: { label: string; segments: Segment[] }) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0)
  return (
    <div className="space-y-3">
      <div aria-hidden className="flex h-2.5 gap-0.5">
        {total === 0 && <div className="flex-1 bg-dotted-track" />}
        {segments
          .filter((segment) => segment.value > 0)
          .map((segment) => (
            <div
              key={segment.label}
              title={`${segment.label}: ${formatNumber(segment.value)}`}
              className={cn('min-w-1 first:rounded-l-sm last:rounded-r-sm', segment.color)}
              style={{ flexGrow: segment.value, flexBasis: 0 }}
            />
          ))}
      </div>
      <table className="w-full text-sm">
        <caption className="sr-only">{label}</caption>
        <tbody>
          {segments.map((segment) => (
            <tr key={segment.label} className="border-b last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <span aria-hidden className={cn('mr-2.5 inline-block size-2.5 rounded-xs', segment.color)} />
                {segment.label}
                {segment.note && <span className="block pl-5 text-xs text-muted">{segment.note}</span>}
              </th>
              <td className="py-2 text-right align-top tabular-nums">{formatNumber(segment.value)}</td>
              <td className="w-14 py-2 text-right align-top text-muted tabular-nums">
                {total > 0 ? formatPercent(segment.value, total) : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
