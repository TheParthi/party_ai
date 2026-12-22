import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { PageHeader } from '@/components/ui/page'
import { EmptyState } from '@/components/ui/states'
import { formatAgo, formatNumber } from '@/lib/format'
import { AddProviderDialog } from './add-provider-dialog'
import { useProviders, type Provider } from './api'
import { FAILURES, ProviderState } from './labels'

const COLUMNS: Column<Provider>[] = [
  {
    id: 'provider',
    header: 'Provider',
    cell: (provider) => (
      <>
        <Link
          to={`/providers/${provider.id}`}
          className="touch-link font-medium wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
        >
          {provider.name}
        </Link>
        {provider.name !== provider.type_name && (
          <span className="block text-xs text-muted">{provider.type_name}</span>
        )}
      </>
    ),
  },
  {
    id: 'state',
    header: 'State',
    cell: (provider) => (
      <>
        <ProviderState provider={provider} />
        {provider.connection_status === 'FAILING' && provider.last_failure_category && (
          <span className="block text-xs text-muted">{FAILURES[provider.last_failure_category].label}</span>
        )}
      </>
    ),
  },
  {
    id: 'key',
    header: 'API key',
    hideBelow: 'sm',
    cell: (provider) => provider.credential?.masked_hint ?? <span className="text-muted">None</span>,
  },
  {
    id: 'latency',
    header: 'Answer time',
    align: 'right',
    hideBelow: 'lg',
    cell: (provider) =>
      provider.last_test_latency_ms === null ? (
        <span className="text-muted">Not measured</span>
      ) : (
        `${formatNumber(provider.last_test_latency_ms)} ms`
      ),
  },
  {
    id: 'success',
    header: 'Last worked',
    align: 'right',
    hideBelow: 'md',
    cell: (provider) =>
      provider.last_success_at ? formatAgo(provider.last_success_at) : <span className="text-muted">Never</span>,
  },
]

export function Component() {
  const [adding, setAdding] = useState(false)
  const query = useProviders()
  const addButton = (
    <Button variant="primary" onClick={() => setAdding(true)}>
      <Plus aria-hidden />
      Add provider
    </Button>
  )
  return (
    <>
      <PageHeader
        title="AI Providers"
        description="The companies and servers whose models answer requests."
        actions={query.data && query.data.length > 0 && addButton}
      />
      <DataTable
        caption="AI providers"
        columns={COLUMNS}
        rows={query.data}
        rowKey={(provider) => provider.id}
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        loadingRows={3}
        empty={
          <div className="border-t">
            <EmptyState title="No provider yet" action={addButton}>
              Add one, give it an API key and test the connection. After that you can choose its models.
            </EmptyState>
          </div>
        }
      />
      <AddProviderDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}
