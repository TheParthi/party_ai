import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FactList, PageHeader } from '@/components/ui/page'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { useProviders } from '@/features/providers/api'
import { FAILURES } from '@/features/providers/labels'
import { formatDateTime } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { useModels, useUpdateModel, useValidateModel, type Model } from './api'
import { AvailabilityBadge, capabilitiesOf, priceText, tokensText } from './labels'
import { ModelDialog } from './model-dialog'

const COLUMNS: Column<Model>[] = [
  {
    id: 'model',
    header: 'Model',
    cell: (model) => (
      <>
        <span className="font-medium wrap-anywhere">{model.display_name}</span>
        <span className="block text-xs wrap-anywhere text-muted">{model.model_identifier}</span>
        <span className="block text-xs text-muted md:hidden">{model.provider_name}</span>
      </>
    ),
  },
  { id: 'provider', header: 'Provider', hideBelow: 'md', cell: (model) => model.provider_name },
  {
    id: 'price',
    header: 'Price for a million tokens',
    hideBelow: 'lg',
    cell: (model) => <Price model={model} />,
  },
  { id: 'availability', header: 'At the provider', hideBelow: 'sm', cell: (model) => <AvailabilityBadge model={model} /> },
  { id: 'enabled', header: 'In use', align: 'right', cell: (model) => <UseSwitch model={model} /> },
]

function Price({ model }: { model: Model }) {
  const price = priceText(model)
  if (!price) return <StatusBadge tone="warning">Not set</StatusBadge>
  return (
    <>
      {price}
      {!model.price_verified && <span className="block text-xs text-muted">Not verified</span>}
    </>
  )
}

function UseSwitch({ model }: { model: Model }) {
  const update = useUpdateModel()
  return (
    <Switch
      aria-label={`Use ${model.display_name}`}
      checked={model.is_enabled}
      // Only a confirmed model can be turned on. Turning off always works.
      disabled={update.isPending || (!model.is_enabled && model.availability !== 'AVAILABLE')}
      onCheckedChange={(on) =>
        update.mutate(
          { id: model.id, is_enabled: on },
          {
            onSuccess: () => toast.success(`Turned ${on ? 'on' : 'off'} ${model.display_name}`),
            onError: (error) => toast.error('This did not work', { description: error.message }),
          },
        )
      }
    />
  )
}

export function Component() {
  const [dialog, setDialog] = useState<{ model?: Model } | null>(null)
  const list = useListParams(100)
  const providerId = list.get('provider')
  const query = useModels()
  const providers = useProviders()
  const rows = query.data?.filter((model) => !providerId || model.provider_id === providerId)
  const noProvider = providers.data?.length === 0

  return (
    <>
      <PageHeader
        title="AI Models"
        description="The models the assistant may use. Prices decide how much of the budget each answer takes."
        actions={
          query.data &&
          query.data.length > 0 && (
            <Button variant="primary" onClick={() => setDialog({})}>
              <Plus aria-hidden />
              Add model
            </Button>
          )
        }
      />
      <div>
        {(providers.data?.length ?? 0) > 1 && (
          <Select
            aria-label="Provider"
            value={providerId}
            onValueChange={(provider) => list.setFilters({ provider })}
            options={(providers.data ?? []).map(({ id, name }) => ({ value: id, label: name }))}
            emptyLabel="All providers"
            className="mb-5 sm:max-w-60"
          />
        )}
        <DataTable
          caption="AI models"
          columns={COLUMNS}
          rows={rows}
          rowKey={(model) => model.id}
          rowLabel={(model) => model.display_name}
          detail={(model) => <ModelDetail model={model} onEdit={() => setDialog({ model })} />}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          loadingRows={3}
          empty={
            <div className="border-t">
              {noProvider ? (
                <EmptyState
                  title="Add a provider first"
                  action={
                    <Button variant="primary" asChild>
                      <Link to="/providers">Go to AI Providers</Link>
                    </Button>
                  }
                >
                  Models belong to a provider and are checked with its API key.
                </EmptyState>
              ) : (
                <EmptyState
                  title={query.data?.length ? 'No model of this provider yet' : 'No model yet'}
                  action={
                    <Button variant="primary" onClick={() => setDialog({})}>
                      <Plus aria-hidden />
                      Add model
                    </Button>
                  }
                >
                  Choose from the models your provider offers, then enter what they cost.
                </EmptyState>
              )}
            </div>
          }
        />
      </div>
      <ModelDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        model={dialog?.model}
        providerId={providerId}
      />
    </>
  )
}

function ModelDetail({ model, onEdit }: { model: Model; onEdit: () => void }) {
  const validate = useValidateModel()
  const check = () =>
    validate.mutate(model.id, {
      onSuccess: (result) =>
        result.last_validation_error
          ? toast.error(`${model.display_name} could not be confirmed`, {
              description: FAILURES[result.last_validation_error].advice,
            })
          : toast.success(`The provider offers ${model.display_name}`),
      onError: (error) => toast.error('The check could not run', { description: error.message }),
    })
  return (
    <div className="max-w-2xl space-y-4">
      <FactList
        facts={[
          {
            label: 'Price for a million tokens',
            value: priceText(model) ?? 'Not set',
            note: model.price_verified
              ? `Verified. Source: ${model.price_source}`
              : priceText(model)
                ? 'Not verified, so costs are shown as estimates.'
                : 'Costs cannot be worked out, so a fixed allowance counts against the budget.',
          },
          {
            label: 'Reads at most',
            value: tokensText(model.context_window),
            note: model.context_window !== null && (model.limits_verified ? 'Reported by the provider' : 'Entered by hand'),
          },
          { label: 'Writes at most', value: tokensText(model.max_output_tokens) },
          { label: 'Can do', value: capabilitiesOf(model).join(', ') || 'Nothing is ticked' },
          {
            label: 'Last checked',
            value: model.last_validated_at ? formatDateTime(model.last_validated_at) : 'Never',
            note: model.last_validation_error && FAILURES[model.last_validation_error].advice,
          },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onEdit} aria-label={`Edit ${model.display_name}`}>
          Edit
        </Button>
        <Button size="sm" pending={validate.isPending} onClick={check} aria-label={`Check ${model.display_name} with the provider`}>
          Check with the provider
        </Button>
      </div>
    </div>
  )
}
