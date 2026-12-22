import type { Schema } from '@quickassist/shared-types'
import { DataTable, type Column } from '@/components/ui/data-table'
import { StatusBadge, type StatusTone } from '@/components/ui/status-badge'
import { EmptyState } from '@/components/ui/states'
import { formatAgo, formatNumber, humanize } from '@/lib/format'

type ProviderHealth = Schema<'ProviderHealth'>

const CONNECTION: Record<Schema<'ConnectionStatus'>, { tone: StatusTone; label: string }> = {
  HEALTHY: { tone: 'success', label: 'Working' },
  FAILING: { tone: 'danger', label: 'Failing' },
  UNTESTED: { tone: 'pending', label: 'Not tested' },
}

export function ConnectionBadge({ status, enabled = true }: { status: ProviderHealth['connection_status']; enabled?: boolean }) {
  if (!enabled) return <StatusBadge tone="neutral">Turned off</StatusBadge>
  return <StatusBadge tone={CONNECTION[status].tone}>{CONNECTION[status].label}</StatusBadge>
}

const COLUMNS: Column<ProviderHealth>[] = [
  { id: 'name', header: 'Provider', cell: (provider) => <span className="font-medium">{provider.name}</span> },
  {
    id: 'status',
    header: 'Connection',
    cell: (provider) => (
      <>
        <ConnectionBadge status={provider.connection_status} enabled={provider.is_enabled} />
        {provider.connection_status === 'FAILING' && provider.last_failure_category && (
          <span className="block text-xs text-muted">{humanize(provider.last_failure_category)}</span>
        )}
      </>
    ),
  },
  {
    id: 'latency',
    header: 'Answer time',
    align: 'right',
    hideBelow: 'sm',
    cell: (provider) =>
      provider.last_test_latency_ms === null ? (
        <span className="text-muted">Not measured</span>
      ) : (
        `${formatNumber(provider.last_test_latency_ms)} ms`
      ),
  },
  {
    id: 'tested',
    header: 'Last tested',
    align: 'right',
    cell: (provider) => (provider.last_test_at ? formatAgo(provider.last_test_at) : <span className="text-muted">Never</span>),
  },
]

export function ProviderHealthTable({ providers }: { providers: ProviderHealth[] }) {
  return (
    <DataTable
      caption="Provider health"
      columns={COLUMNS}
      rows={providers}
      rowKey={(provider) => provider.id}
      empty={
        <EmptyState title="No provider is set up" className="pt-0">
          The assistant cannot answer until a provider and its key are added.
        </EmptyState>
      }
    />
  )
}
