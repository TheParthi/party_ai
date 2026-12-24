import { describeMoment } from '@quickassist/ui/lib/allowance'
import { Meter } from '@/components/ui/meter'
import { EmptyState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { countOf, formatAgo, formatNumber } from '@/lib/format'
import type { KeyModel } from './api'
import { quotaParts } from './left'

/** From this share on it is worth a warning. */
const LOW = 0.2

export function KeyLimits({ models, now }: { models: KeyModel[]; now: number }) {
  if (models.length === 0) {
    return (
      <EmptyState title="No model of this provider is set up" className="pt-0">
        Limits appear here after the first answer of a model.
      </EmptyState>
    )
  }
  return (
    <ul className="border-t">
      {models.map((model) => (
        <li
          key={model.identifier}
          className="grid gap-x-12 gap-y-3 border-b py-4 text-sm last:border-0 last:pb-0 lg:grid-cols-[17rem_minmax(0,1fr)]"
        >
          <div>
            <h3 className="font-medium wrap-anywhere">{model.name}</h3>
            <p className="text-xs wrap-anywhere text-muted">{model.identifier}</p>
            <p className="pt-1">
              {countOf(model.calls_today, 'call')} today, {formatNumber(model.calls)} in 30 days
            </p>
            {model.failed > 0 && (
              <p className="text-muted">
                {formatNumber(model.failed)} failed
                {model.rate_limited > 0 && `, ${formatNumber(model.rate_limited)} because a limit was reached`}
              </p>
            )}
          </div>
          <ModelLimits model={model} now={now} />
        </li>
      ))}
    </ul>
  )
}

function ModelLimits({ model, now }: { model: KeyModel; now: number }) {
  const parts = model.quota ? quotaParts(model.quota, now) : []
  if (!model.quota || parts.length === 0) {
    return (
      <p className="max-w-prose text-muted">
        {model.calls > 0
          ? 'This provider does not say what is left. Look at its own website for the limits of your account.'
          : 'Not known yet. Some providers say with every answer how much is left; it appears here after the first one.'}
      </p>
    )
  }
  return (
    <div className="grid content-start gap-x-8 gap-y-4 sm:grid-cols-2">
      {parts.map(({ unit, limit, left, resetsAt, runsOutAt }) => {
        const used = limit - left
        const low = left <= limit * LOW
        return (
          <div key={unit} className="space-y-1.5">
            <p className="tabular-nums">
              <span className="font-semibold">{formatNumber(left)}</span> of {formatNumber(limit)} {unit} left
            </p>
            <Meter
              label={`${model.name}, ${unit}`}
              valueText={`${formatNumber(used)} of ${formatNumber(limit)} ${unit} used`}
              value={used}
              max={limit}
              tone={left === 0 ? 'danger' : low ? 'warning' : 'normal'}
            />
            {left === 0 ? (
              <StatusBadge tone="danger" className="text-xs whitespace-normal">
                Used up{resetsAt && `. Free again ${describeMoment(resetsAt)}`}
              </StatusBadge>
            ) : runsOutAt ? (
              <StatusBadge tone="warning" className="text-xs whitespace-normal">
                At the pace of the last hour used up {describeMoment(runsOutAt)}
              </StatusBadge>
            ) : (
              <p className="text-xs text-muted">
                {resetsAt ? `All free again ${describeMoment(resetsAt)}` : 'All free again since then'}
              </p>
            )}
          </div>
        )
      })}
      <p className="text-xs text-muted sm:col-span-2">The provider said this {formatAgo(model.quota.seen_at)}.</p>
    </div>
  )
}
