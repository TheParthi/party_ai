import { useState } from 'react'
import { toast } from 'sonner'
import { PRODUCT_NAMES, PRODUCTS, type Product, type ProductAccess } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { Allowances, periodOf, planNameOf } from '@/features/plans/allowances'
import {
  useEndPlan,
  useTakeBack,
  useUserAccess,
  type Grant,
  type Subscription,
  type UserAccess,
} from '@/features/plans/api'
import { countOf, formatDate } from '@/lib/format'
import { GiveExtraDialog } from './give-extra-dialog'
import { GivePlanDialog } from './give-plan-dialog'

type Person = { id: string; name: string }
type OpenDialog =
  | { kind: 'extra' | 'plan'; product: Product }
  | { kind: 'take-back'; grant: Grant }
  | { kind: 'end'; subscription: Subscription }
  | null

/** What this person may use, what they used, and everything that was given to them. */
export function UserAccessSection({ person }: { person: Person }) {
  const query = useUserAccess(person.id)
  return (
    <Section
      split
      title="Plans and limits"
      description="What this person may use in each product, and how much is left."
    >
      {query.data ? (
        <AccessView person={person} data={query.data} />
      ) : query.error ? (
        <ErrorState
          title="The limits could not be loaded"
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          className="pt-0"
        />
      ) : (
        <div className="grid gap-8 sm:grid-cols-2">
          <LoadingNote>Loading the limits</LoadingNote>
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      )}
    </Section>
  )
}

function AccessView({ person, data }: { person: Person; data: UserAccess }) {
  const [open, setOpen] = useState<OpenDialog>(null)
  const takeBack = useTakeBack(person.id)
  const end = useEndPlan(person.id)
  const close = (stay: boolean) => !stay && setOpen(null)
  // The time is read once for the table, so a row does not change while it is looked at.
  const [now] = useState(() => Date.now())

  const grants: Column<Grant>[] = [
    {
      id: 'what',
      header: 'Given',
      cell: (grant) => (
        <>
          {describeGrant(grant)}
          <span className="block text-xs text-muted">{PRODUCT_NAMES[grant.product]}</span>
          {grant.note && <span className="block text-xs wrap-anywhere text-muted">{grant.note}</span>}
        </>
      ),
    },
    {
      id: 'until',
      header: 'Until',
      cell: (grant) => (grant.expires_at ? formatDate(grant.expires_at) : 'You take it back'),
    },
    {
      id: 'action',
      header: 'Action',
      align: 'right',
      cell: (grant) => (
        <Button
          size="sm"
          className="-my-1"
          aria-label={`Take back: ${describeGrant(grant)}`}
          onClick={() => setOpen({ kind: 'take-back', grant })}
        >
          Take back
        </Button>
      ),
    },
  ]

  const subscriptions: Column<Subscription>[] = [
    {
      id: 'plan',
      header: 'Plan',
      cell: (one) => (
        <>
          {one.plan_name}
          <span className="block text-xs text-muted">{PRODUCT_NAMES[one.product]}</span>
        </>
      ),
    },
    {
      id: 'time',
      header: 'From and until',
      cell: (one) => `${formatDate(one.starts_at)} to ${formatDate(one.ended_early_at ?? one.ends_at)}`,
    },
    {
      id: 'state',
      header: 'State',
      align: 'right',
      cell: (one) =>
        one.ended_early_at || Date.parse(one.ends_at) <= now ? (
          <StatusBadge tone="neutral">Ended</StatusBadge>
        ) : (
          <Button
            size="sm"
            className="-my-1"
            aria-label={`End the plan ${one.plan_name}`}
            onClick={() => setOpen({ kind: 'end', subscription: one })}
          >
            End now
          </Button>
        ),
    },
  ]

  return (
    <div className="space-y-8">
      <div className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
        {PRODUCTS.map((product) => {
          const access = data.access.find((one) => one.product === product)
          return (
            access && <ProductAccessView key={product} access={access} onGive={(kind) => setOpen({ kind, product })} />
          )
        })}
      </div>
      {data.grants.length > 0 && (
        <DataTable caption="Extras" columns={grants} rows={data.grants} rowKey={(grant) => grant.id} empty={null} />
      )}
      {data.subscriptions.length > 0 && (
        <DataTable
          caption="Bought and given plans"
          columns={subscriptions}
          rows={data.subscriptions}
          rowKey={(one) => one.id}
          empty={null}
        />
      )}

      {open?.kind === 'extra' && <GiveExtraDialog person={person} product={open.product} onOpenChange={close} />}
      {open?.kind === 'plan' && <GivePlanDialog person={person} product={open.product} onOpenChange={close} />}
      {open?.kind === 'take-back' && (
        <ConfirmDialog
          open
          onOpenChange={close}
          title="Take this back?"
          description={`${describeGrant(open.grant)} for the ${PRODUCT_NAMES[open.grant.product]}. The limits of the plan of ${person.name} count again at once.`}
          confirmLabel="Take back"
          onConfirm={async () => {
            await takeBack.mutateAsync(open.grant.id)
            toast.success('Taken back')
          }}
        />
      )}
      {open?.kind === 'end' && (
        <ConfirmDialog
          open
          onOpenChange={close}
          title={`End the plan ${open.subscription.plan_name} now?`}
          description={`${person.name} has the limits of the free plan at once. This does not return any money.`}
          confirmLabel="End plan"
          onConfirm={async () => {
            await end.mutateAsync(open.subscription.id)
            toast.success(`Ended ${open.subscription.plan_name}`)
          }}
        />
      )}
    </div>
  )
}

function ProductAccessView({ access, onGive }: { access: ProductAccess; onGive: (kind: 'extra' | 'plan') => void }) {
  const name = PRODUCT_NAMES[access.product]
  const period = periodOf(access)
  const unlimited = ['ADMINISTRATOR', 'FREE_FOR_ALL'].includes(access.source)
  return (
    <section aria-label={name} className="space-y-4">
      <div className="text-sm">
        <h3 className="text-base font-medium">{name}</h3>
        <p className="text-muted">
          {planNameOf(access)}
          {period && `. ${period}`}
        </p>
      </div>
      <Allowances access={access} product={name} />
      {!unlimited && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" aria-label={`Give more of the ${name}`} onClick={() => onGive('extra')}>
            Give more
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Give a plan of the ${name}`} onClick={() => onGive('plan')}>
            Give a plan
          </Button>
        </div>
      )}
    </section>
  )
}

function describeGrant({ is_unlimited, text_extra, image_extra, audio_minutes_extra }: Grant) {
  if (is_unlimited) return 'No limits'
  return [
    text_extra > 0 && countOf(text_extra, 'text answer'),
    image_extra > 0 && countOf(image_extra, 'image answer'),
    audio_minutes_extra > 0 && `${countOf(audio_minutes_extra, 'minute')} of listening`,
  ]
    .filter(Boolean)
    .join(', ')
}
