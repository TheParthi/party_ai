import { StatusBadge } from '@/components/ui/status-badge'
import { EmptyState } from '@/components/ui/states'
import { formatAgo, formatDateTime } from '@/lib/format'
import { actionLabel } from './actions'
import type { AuditEntry } from './api'

export function ActivityList({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) {
    return (
      <EmptyState title="Nothing recorded yet" className="pt-0">
        Sign-ins and changes made by administrators appear here.
      </EmptyState>
    )
  }
  return (
    <ul className="-mt-2.5 text-sm">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-baseline justify-between gap-4 border-b py-2.5 last:border-0">
          <span className="min-w-0">
            {entry.outcome === 'FAILURE' ? (
              <StatusBadge tone="danger" className="whitespace-normal">
                {actionLabel(entry.action, entry.outcome)}
              </StatusBadge>
            ) : (
              actionLabel(entry.action)
            )}
            <span className="block truncate text-xs text-muted">{entry.actor_email ?? 'System'}</span>
          </span>
          <time dateTime={entry.created_at} title={formatDateTime(entry.created_at)} className="shrink-0 text-xs text-muted">
            {formatAgo(entry.created_at)}
          </time>
        </li>
      ))}
    </ul>
  )
}
