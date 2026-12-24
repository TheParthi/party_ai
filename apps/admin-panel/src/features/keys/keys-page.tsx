import { useState } from 'react'
import { Link } from 'react-router'
import { describeMoment } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { PageHeader } from '@/components/ui/page'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { ConnectionBadge } from '@/features/overview/provider-health'
import { useProviders, type Provider } from '@/features/providers/api'
import { KeyDialog, RevokeKeyDialog } from '@/features/providers/key-dialogs'
import { FAILURES } from '@/features/providers/labels'
import { formatNumber } from '@/lib/format'
import { useKeyTracking } from './api'
import { KeyMenu } from './key-menu'
import { whatIsLeft, type Left } from './left'

type OpenDialog = { kind: 'key' | 'revoke'; providerId: string } | null

export function Component() {
  const query = useProviders()
  const tracking = useKeyTracking()
  const [open, setOpen] = useState<OpenDialog>(null)
  const chosen = query.data?.find((provider) => provider.id === open?.providerId)
  const close = (stay: boolean) => !stay && setOpen(null)
  const trackingOf = (provider: Provider) => tracking.data?.keys.find((key) => key.provider_id === provider.id)
  const mostUrgent = (provider: Provider) => {
    const key = trackingOf(provider)
    return key && whatIsLeft(key, tracking.dataUpdatedAt)[0]
  }

  const columns: Column<Provider>[] = [
    {
      id: 'provider',
      header: 'Provider',
      cell: (provider) => (
        <>
          <Link
            to={provider.credential ? `/keys/${provider.id}` : `/providers/${provider.id}`}
            className="touch-link font-medium wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
          >
            {provider.name}
          </Link>
          <span className="block text-xs text-muted">{provider.credential?.masked_hint ?? 'No key'}</span>
          {provider.credential && mostUrgent(provider) && (
            <span className="block text-xs text-muted md:hidden">{mostUrgent(provider)?.text} left</span>
          )}
        </>
      ),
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
      id: 'today',
      header: 'Calls today',
      align: 'right',
      hideBelow: 'sm',
      cell: (provider) => {
        const key = trackingOf(provider)
        return key && formatNumber(key.calls_today)
      },
    },
    {
      id: 'left',
      header: 'Left',
      align: 'right',
      hideBelow: 'md',
      cell: (provider) => {
        if (!trackingOf(provider)) return null
        const left = mostUrgent(provider)
        if (!left) return <span className="text-muted">Not known</span>
        return (
          <>
            {left.text}
            <span className="block text-xs text-muted">{left.of}</span>
          </>
        )
      },
    },
    {
      id: 'ends',
      header: 'Runs out',
      align: 'right',
      cell: (provider) => trackingOf(provider) && <RunsOut left={mostUrgent(provider)} />,
    },
    {
      id: 'actions',
      header: 'Action',
      align: 'right',
      cell: (provider) =>
        provider.credential ? (
          <KeyMenu provider={provider} onChoose={(kind) => setOpen({ kind, providerId: provider.id })} />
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
        description="One key for each provider, how much it is used, and what is left of it. Keys are encrypted and never shown again after saving."
      />
      {tracking.error && !tracking.data && (
        <ErrorState
          title="The use of the keys could not be loaded"
          error={tracking.error}
          onRetry={() => void tracking.refetch()}
          retrying={tracking.isFetching}
        />
      )}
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

function RunsOut({ left }: { left: Left | undefined }) {
  if (!left) return <span className="text-muted">Not known</span>
  if (left.share === 0) return <StatusBadge tone="danger">Used up</StatusBadge>
  if (!left.runsOutAt) return <span className="text-muted">Not at this pace</span>
  return (
    <StatusBadge tone="warning" className="whitespace-normal">
      <span className="inline-block first-letter:uppercase">{describeMoment(left.runsOutAt)}</span>
    </StatusBadge>
  )
}
