import { useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PageHeader } from '@/components/ui/page'
import { EmptyState } from '@/components/ui/states'
import { ConnectionBadge } from '@/features/overview/provider-health'
import { useProviders, type Provider } from '@/features/providers/api'
import { KeyDialog, RevokeKeyDialog } from '@/features/providers/key-dialogs'
import { FAILURES } from '@/features/providers/labels'
import { formatAgo, formatDate } from '@/lib/format'

type OpenDialog = { kind: 'key' | 'revoke'; providerId: string } | null

export function Component() {
  const query = useProviders()
  const [open, setOpen] = useState<OpenDialog>(null)
  const chosen = query.data?.find((provider) => provider.id === open?.providerId)
  const close = (stay: boolean) => !stay && setOpen(null)

  const columns: Column<Provider>[] = [
    {
      id: 'provider',
      header: 'Provider',
      cell: (provider) => (
        <Link
          to={`/providers/${provider.id}`}
          className="touch-link font-medium wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
        >
          {provider.name}
        </Link>
      ),
    },
    {
      id: 'key',
      header: 'API key',
      cell: (provider) => provider.credential?.masked_hint ?? <span className="text-muted">None</span>,
    },
    {
      id: 'status',
      header: 'Last result',
      hideBelow: 'sm',
      cell: ({ credential, connection_status, last_failure_category }) =>
        credential && (
          <>
            <ConnectionBadge status={connection_status} />
            {connection_status === 'FAILING' && last_failure_category && (
              <span className="block text-xs text-muted">{FAILURES[last_failure_category].label}</span>
            )}
          </>
        ),
    },
    {
      id: 'worked',
      header: 'Last worked',
      align: 'right',
      hideBelow: 'md',
      cell: ({ credential }) =>
        credential && (credential.last_success_at ? formatAgo(credential.last_success_at) : 'Never'),
    },
    {
      id: 'added',
      header: 'Added',
      align: 'right',
      hideBelow: 'lg',
      cell: ({ credential }) => credential && formatDate(credential.created_at),
    },
    {
      id: 'actions',
      header: 'Action',
      align: 'right',
      cell: (provider) =>
        provider.credential ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="-my-2" aria-label={`Manage the key of ${provider.name}`}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setOpen({ kind: 'key', providerId: provider.id })}>
                Replace key
              </DropdownMenuItem>
              <DropdownMenuItem tone="danger" onSelect={() => setOpen({ kind: 'revoke', providerId: provider.id })}>
                Revoke key
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            size="sm"
            className="-my-1"
            aria-label={`Add an API key to ${provider.name}`}
            onClick={() => setOpen({ kind: 'key', providerId: provider.id })}
          >
            Add key
          </Button>
        ),
    },
  ]

  return (
    <>
      <PageHeader
        title="API Keys"
        description="One key for each provider. Keys are encrypted and never shown again after saving."
      />
      <DataTable
        caption="API keys"
        columns={columns}
        rows={query.data}
        rowKey={(provider) => provider.id}
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        loadingRows={3}
        empty={
          <div className="border-t">
            <EmptyState
              title="No provider to add a key to"
              action={
                <Button variant="primary" asChild>
                  <Link to="/providers">Go to AI Providers</Link>
                </Button>
              }
            >
              A key belongs to a provider, so add the provider first.
            </EmptyState>
          </div>
        }
      />
      {chosen && (
        <>
          <KeyDialog provider={chosen} open={open?.kind === 'key'} onOpenChange={close} />
          <RevokeKeyDialog provider={chosen} open={open?.kind === 'revoke'} onOpenChange={close} />
        </>
      )}
    </>
  )
}
