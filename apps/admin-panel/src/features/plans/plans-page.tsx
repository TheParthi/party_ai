import { useState } from 'react'
import { MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { PRODUCT_NAMES, PRODUCTS } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DataTable, type Column } from '@/components/ui/data-table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState, Notice } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { useSettings, type RuntimeSettings } from '@/features/settings/api'
import { SettingsForm } from '@/features/system/settings-form'
import { countOf, formatMoney, formatNumber } from '@/lib/format'
import { useDeletePlan, usePlans, type Plan, type Product } from './api'
import { FreeSwitch } from './free-switch'
import { OnlinePayment } from './online-payment'
import { PlanDialog } from './plan-dialog'
import { SELLING_SETTINGS } from './selling-settings'

export function Component() {
  const plans = usePlans()
  const settings = useSettings()
  return (
    <>
      <PageHeader
        title="Plans & Prices"
        description="What people may use for free and what they can buy. The website shows every change at once. Plans that were sold already keep their limits."
      />
      {PRODUCTS.map((product) => (
        <ProductPlans key={product} product={product} query={plans} settings={settings.data} />
      ))}
      <Section
        split
        title="Paying on the website"
        description="Through Razorpay, by UPI, card or bank. The plan starts by itself as soon as the money has arrived."
      >
        <OnlinePayment on={settings.data?.online_payment_enabled} />
      </Section>
      {SELLING_SETTINGS.map((group) => (
        <Section key={group.title} split title={group.title} description={group.description}>
          {settings.data ? (
            <SettingsForm
              settings={settings.data}
              fields={group.fields}
              saveLabel={group.saveLabel}
              saved="Saved. The website shows it now."
            />
          ) : settings.error ? (
            <ErrorState
              title="The settings could not be loaded"
              error={settings.error}
              onRetry={() => void settings.refetch()}
              retrying={settings.isFetching}
              className="pt-0"
            />
          ) : (
            <div className="max-w-md space-y-5">
              <LoadingNote>{`Loading ${group.title.toLowerCase()}`}</LoadingNote>
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          )}
        </Section>
      ))}
    </>
  )
}

type ProductPlansProps = {
  product: Product
  query: ReturnType<typeof usePlans>
  settings: RuntimeSettings | undefined
}
type OpenDialog = { kind: 'edit' | 'delete'; plan: Plan } | { kind: 'add' } | null

function ProductPlans({ product, query, settings }: ProductPlansProps) {
  const [open, setOpen] = useState<OpenDialog>(null)
  const close = (stay: boolean) => !stay && setOpen(null)
  const rows = query.data?.filter((plan) => plan.product === product)
  const name = PRODUCT_NAMES[product]
  const freeForAll = settings?.[product === 'EXTENSION' ? 'extension_free_for_all' : 'desktop_free_for_all']

  const columns: Column<Plan>[] = [
    {
      id: 'name',
      header: 'Plan',
      cell: (plan) => (
        <>
          <span className="font-medium wrap-anywhere">{plan.name}</span>
          <span className="block text-xs text-muted">{priceOf(plan)}</span>
          <span className="block text-xs text-muted md:hidden">{limitsOf(plan)}</span>
        </>
      ),
    },
    {
      id: 'text',
      header: 'Text answers',
      align: 'right',
      hideBelow: 'md',
      cell: (plan) => limit(plan.text_limit),
    },
    {
      id: 'image',
      header: 'Image answers',
      align: 'right',
      hideBelow: 'md',
      cell: (plan) => limit(plan.image_limit),
    },
    {
      id: 'audio',
      header: 'Listening',
      align: 'right',
      hideBelow: 'md',
      cell: (plan) => limit(plan.audio_minutes, ' min'),
    },
    {
      id: 'website',
      header: 'On the website',
      cell: (plan) => (
        <>
          {plan.is_public ? (
            <StatusBadge tone="success">Shown</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Hidden</StatusBadge>
          )}
          {plan.is_recommended && <span className="block text-xs text-muted">Recommended</span>}
        </>
      ),
    },
    {
      id: 'people',
      header: 'People',
      align: 'right',
      hideBelow: 'sm',
      cell: (plan) =>
        plan.is_free ? <span className="text-muted">Everybody else</span> : formatNumber(plan.active_subscriptions),
    },
    {
      id: 'actions',
      header: 'Action',
      align: 'right',
      cell: (plan) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-my-2"
              aria-label={`Manage the plan ${plan.name} of the ${name}`}
            >
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setOpen({ kind: 'edit', plan })}>Edit plan</DropdownMenuItem>
            {!plan.is_free && (
              <DropdownMenuItem tone="danger" onSelect={() => setOpen({ kind: 'delete', plan })}>
                Delete plan
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]

  return (
    <Section
      title={name}
      actions={
        <Button aria-label={`Add a plan for the ${name}`} onClick={() => setOpen({ kind: 'add' })}>
          <Plus aria-hidden />
          Add plan
        </Button>
      }
    >
      <div className="space-y-5">
        {freeForAll !== undefined && <FreeSwitch product={product} on={freeForAll} />}
        <DataTable
          caption={`Plans of the ${name}`}
          columns={columns}
          rows={rows}
          rowKey={(plan) => plan.id}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          loadingRows={2}
          empty={null}
        />
        {rows && !freeForAll && !rows.some((plan) => plan.is_public && !plan.is_free) && (
          <Notice>
            Nobody can buy a plan yet: no paid plan is shown on the website. Edit one and show it, or add one.
          </Notice>
        )}
      </div>
      <PlanDialog
        product={product}
        plan={open?.kind === 'edit' ? open.plan : null}
        open={open?.kind === 'add' || open?.kind === 'edit'}
        onOpenChange={close}
      />
      {open?.kind === 'delete' && <DeletePlan plan={open.plan} onOpenChange={close} />}
    </Section>
  )
}

function DeletePlan({ plan, onOpenChange }: { plan: Plan; onOpenChange: (open: boolean) => void }) {
  const remove = useDeletePlan(plan.id)
  return (
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title={`Delete the plan ${plan.name}?`}
      description="It disappears from the website. A plan that somebody has ordered cannot be deleted; hide it instead."
      confirmLabel="Delete plan"
      onConfirm={async () => {
        await remove.mutateAsync(undefined)
        toast.success(`Deleted ${plan.name}`)
      }}
    />
  )
}

const limit = (value: number | null, unit = '') => (value === null ? 'No limit' : `${formatNumber(value)}${unit}`)

const limitsOf = (plan: Plan) =>
  `${limit(plan.text_limit)} text, ${limit(plan.image_limit)} image, ${limit(plan.audio_minutes, ' min')} listening`.toLowerCase()

function priceOf(plan: Plan) {
  if (!plan.is_free) return `${formatMoney(plan.price)} for ${countOf(plan.period_days ?? 0, 'day')}`
  return plan.period_days ? `Free, again every ${countOf(plan.period_days, 'day')}` : 'Free, once'
}
