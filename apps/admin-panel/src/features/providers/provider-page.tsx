import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FactList, PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, Notice } from '@/components/ui/states'
import { ConnectionBadge } from '@/features/overview/provider-health'
import { formatDateTime, formatNumber } from '@/lib/format'
import { ApiError } from '@/lib/http'
import { useProvider, useSetProviderEnabled, useTestProvider, type ProviderDetail } from './api'
import { EditProviderDialog } from './edit-provider-dialog'
import { KeyDialog, RevokeKeyDialog } from './key-dialogs'
import { CAPABILITY_LABELS, FAILURES, ProviderState } from './labels'

const BACK = { to: '/providers', label: 'AI Providers' }

export function Component() {
  const { providerId = '' } = useParams()
  const { data, error, refetch, isFetching } = useProvider(providerId)
  if (data) return <ProviderView provider={data} />
  return (
    <>
      <PageHeader title="Provider" back={BACK} />
      {error instanceof ApiError && [404, 422].includes(error.status) ? (
        <EmptyState title="This provider does not exist">The link may be wrong. Find it in the list of providers.</EmptyState>
      ) : error ? (
        <ErrorState
          title="This provider could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <div className="space-y-3 border-t pt-5">
          <LoadingNote>Loading the provider</LoadingNote>
          <Skeleton className="w-1/2" />
          <Skeleton className="w-1/3" />
          <Skeleton className="w-2/5" />
        </div>
      )}
    </>
  )
}

type OpenDialog = 'edit' | 'key' | 'revoke' | 'off' | null

function ProviderView({ provider }: { provider: ProviderDetail }) {
  const [open, setOpen] = useState<OpenDialog>(null)
  const close = (stay: boolean) => !stay && setOpen(null)
  const test = useTestProvider(provider.id)
  const setEnabled = useSetProviderEnabled(provider.id)
  const healthy = provider.connection_status === 'HEALTHY'
  const key = provider.credential

  const runTest = () =>
    test.mutate(undefined, {
      onSuccess: (result) =>
        result.ok
          ? toast.success(`Connection works. It answered in ${formatNumber(result.latency_ms)} ms.`)
          : toast.error('The connection failed', { description: result.message }),
      onError: (error) => toast.error('The test could not run', { description: error.message }),
    })
  const turnOn = () =>
    setEnabled.mutate(true, {
      onSuccess: () => toast.success(`Turned on ${provider.name}`),
      onError: (error) => toast.error(`${provider.name} could not be turned on`, { description: error.message }),
    })

  return (
    <>
      <PageHeader
        title={provider.name}
        description={provider.name === provider.type_name ? undefined : provider.type_name}
        back={BACK}
        actions={
          <>
            <Button onClick={() => setOpen('edit')}>Edit</Button>
            {key && (
              <Button variant={healthy ? 'secondary' : 'primary'} pending={test.isPending} onClick={runTest}>
                Test connection
              </Button>
            )}
            {provider.is_enabled ? (
              <Button variant="danger-outline" onClick={() => setOpen('off')}>
                Turn off
              </Button>
            ) : (
              key &&
              healthy && (
                <Button variant="primary" pending={setEnabled.isPending} onClick={turnOn}>
                  Turn on
                </Button>
              )
            )}
          </>
        }
      />
      <NextStep provider={provider} />
      <Section split title="Connection" description="A test asks the provider for its list of models. It costs nothing.">
        <FactList
          className="-mt-2.5 max-w-2xl"
          facts={[
            { label: 'State', value: <ProviderState provider={provider} /> },
            {
              label: 'Last result',
              value: <ConnectionBadge status={provider.connection_status} />,
              note:
                provider.connection_status === 'FAILING' &&
                provider.last_failure_category &&
                FAILURES[provider.last_failure_category].advice,
            },
            {
              label: 'Last tested',
              value: provider.last_test_at ? formatDateTime(provider.last_test_at) : 'Never',
              note:
                provider.last_test_latency_ms !== null && `Answered in ${formatNumber(provider.last_test_latency_ms)} ms`,
            },
            {
              label: 'Last worked',
              value: provider.last_success_at ? formatDateTime(provider.last_success_at) : 'Never',
            },
            {
              label: 'Last failed',
              value: provider.last_failure_at ? formatDateTime(provider.last_failure_at) : 'Never',
              note: provider.last_failure_category && FAILURES[provider.last_failure_category].label,
            },
          ]}
        />
      </Section>
      <Section split title="API key" description="Stored encrypted. Nobody can read it back, including you.">
        {key ? (
          <div className="space-y-4">
            <FactList
              className="-mt-2.5 max-w-2xl"
              facts={[
                { label: 'Current key', value: key.masked_hint },
                { label: 'Added', value: formatDateTime(key.created_at) },
                { label: 'Last worked', value: key.last_success_at ? formatDateTime(key.last_success_at) : 'Never' },
              ]}
            />
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setOpen('key')}>Replace key</Button>
              <Button variant="danger-outline" onClick={() => setOpen('revoke')}>
                Revoke key
              </Button>
            </div>
          </div>
        ) : (
          <EmptyState
            title="No key"
            className="pt-0"
            action={
              <Button variant="primary" onClick={() => setOpen('key')}>
                Add API key
              </Button>
            }
          >
            The assistant cannot use this provider without one.
          </EmptyState>
        )}
        <EarlierKeys provider={provider} />
      </Section>
      <Section split title="Details">
        <FactList
          className="-mt-2.5 max-w-2xl"
          facts={[
            { label: 'Type', value: provider.type_name },
            { label: 'Address', value: provider.base_url ?? 'The provider’s official address' },
            {
              label: 'Can do here',
              value: provider.capabilities.map((capability) => CAPABILITY_LABELS[capability]).join(', '),
              note: 'What this console uses from it. The provider may offer more.',
            },
            { label: 'Added', value: formatDateTime(provider.created_at) },
          ]}
        />
      </Section>
      <EditProviderDialog provider={provider} open={open === 'edit'} onOpenChange={close} />
      <KeyDialog provider={provider} open={open === 'key'} onOpenChange={close} />
      <RevokeKeyDialog provider={provider} open={open === 'revoke'} onOpenChange={close} />
      <ConfirmDialog
        open={open === 'off'}
        onOpenChange={close}
        title={`Turn off ${provider.name}?`}
        description="New requests stop using its models at once and move to the next model of the route, if there is one. The key is kept."
        confirmLabel="Turn off"
        onConfirm={async () => {
          await setEnabled.mutateAsync(false)
          toast.success(`Turned off ${provider.name}`)
        }}
      />
    </>
  )
}

function NextStep({ provider }: { provider: ProviderDetail }) {
  if (!provider.credential) return <Notice>Next step: add an API key.</Notice>
  if (provider.connection_status === 'UNTESTED') return <Notice>Next step: test the connection.</Notice>
  if (provider.connection_status === 'FAILING') {
    return (
      <Notice tone="warning">
        {provider.last_failure_category ? FAILURES[provider.last_failure_category].advice : 'The last request failed.'}
      </Notice>
    )
  }
  if (!provider.is_enabled) return <Notice>The connection works. Next step: turn the provider on.</Notice>
  return (
    <Notice>
      This provider is in use. Choose its models under{' '}
      <Link to={`/models?provider=${provider.id}`} className="touch-link underline underline-offset-2">
        AI Models
      </Link>
      .
    </Notice>
  )
}

type Key = ProviderDetail['credential_history'][number]

const KEY_COLUMNS: Column<Key>[] = [
  { id: 'hint', header: 'Earlier key', cell: (key) => key.masked_hint },
  { id: 'status', header: 'Ended by', cell: (key) => (key.status === 'REVOKED' ? 'Revoked' : 'Replaced') },
  { id: 'added', header: 'Added', align: 'right', hideBelow: 'sm', cell: (key) => formatDateTime(key.created_at) },
  {
    id: 'retired',
    header: 'Erased',
    align: 'right',
    cell: (key) => (key.retired_at ? formatDateTime(key.retired_at) : 'Unknown'),
  },
]

function EarlierKeys({ provider }: { provider: ProviderDetail }) {
  const earlier = provider.credential_history.filter((key) => key.status !== 'ACTIVE')
  if (earlier.length === 0) return null
  return (
    <div className="mt-6">
      <DataTable caption="Earlier keys" columns={KEY_COLUMNS} rows={earlier} rowKey={(key) => key.id} empty={null} />
    </div>
  )
}
