import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { describeMoment } from '@quickassist/ui/lib/allowance'
import { BarChart } from '@/components/bar-chart'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FactList, PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { ConnectionBadge } from '@/features/overview/provider-health'
import { FAILURES } from '@/features/providers/labels'
import { countOf, formatAgo, formatDate, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { useKeyTracking, type KeyTracking } from './api'
import { KeyCredit } from './key-credit'
import { KeyLimits } from './key-limits'
import { whatIsLeft } from './left'

const BACK = { to: '/keys', label: 'API Keys' }

/** Everything that is known about the use of one key. */
export function Component() {
  const { providerId } = useParams()
  const { data, error, refetch, isFetching, dataUpdatedAt } = useKeyTracking()
  const key = data?.keys.find((one) => one.provider_id === providerId)
  if (key) return <KeyView tracked={key} now={dataUpdatedAt} />
  return (
    <>
      <PageHeader title="API key" back={BACK} />
      {data ? (
        <EmptyState
          title="This provider has no API key"
          action={
            <Button asChild>
              <Link to="/keys">Go to API Keys</Link>
            </Button>
          }
        >
          It may have been revoked. Usage of earlier keys is under Usage & Billing.
        </EmptyState>
      ) : error ? (
        <ErrorState
          title="The use of this key could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <div className="space-y-4 border-t pt-5">
          <LoadingNote>Loading the use of the key</LoadingNote>
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-44" />
        </div>
      )}
    </>
  )
}

/** The one sentence an administrator opens this page for. */
function headlineOf(key: KeyTracking, now: number) {
  const [first] = whatIsLeft(key, now)
  if (!first) return key.calls > 0 ? `${countOf(key.calls_today, 'call')} today` : 'Not used yet'
  const name = first.of === 'Credit' ? 'The credit' : first.of
  if (first.share === 0)
    return `${name} is used up${first.resetsAt ? ` until ${describeMoment(first.resetsAt).replace(/^on /, '')}` : ''}`
  if (first.runsOutAt) return `${name} runs out ${describeMoment(first.runsOutAt)}`
  return `${first.text} left`
}

function KeyView({ tracked: key, now }: { tracked: KeyTracking; now: number }) {
  return (
    <>
      <PageHeader title={key.provider_name} description={`Key ${key.masked_hint}${key.type_name === key.provider_name ? '' : `, ${key.type_name}`}`} back={BACK} />
      <section aria-label="What is left" className="space-y-2">
        <h2 className="text-display font-semibold [font-stretch:88%]">{headlineOf(key, now)}</h2>
        <p className="max-w-prose text-sm text-muted">
          Worked out from the pace so far. Read again every 30 seconds while this page is open.
        </p>
      </section>
      <Section
        title="Limits of the provider"
        description="What the provider said with its last answer. Its limits count for its whole account, so other programs with the same account use them too."
      >
        <KeyLimits models={key.models} now={now} />
      </Section>
      <KeyCredit tracked={key} />
      <Section title="Use in the last 30 days">
        <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
          <DaysChart days={key.days} />
          <Facts tracked={key} />
        </div>
      </Section>
      <Section title="Who uses it" description="The five people whose answers cost most in the last 30 days.">
        <DataTable
          caption="People"
          columns={PEOPLE}
          rows={key.users}
          rowKey={(person) => person.user_id}
          empty={
            <EmptyState title="Nobody has used it in the last 30 days" className="pt-0">
              People appear here after their first answer.
            </EmptyState>
          }
        />
      </Section>
    </>
  )
}

const PEOPLE: Column<KeyTracking['users'][number]>[] = [
  {
    id: 'person',
    header: 'Person',
    cell: (person) => (
      <Link
        to={`/users/${person.user_id}`}
        className="touch-link wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
      >
        {person.email}
      </Link>
    ),
  },
  {
    id: 'requests',
    header: 'Requests',
    align: 'right',
    cell: (person) => formatNumber(person.requests),
  },
  {
    id: 'tokens',
    header: 'Tokens',
    align: 'right',
    hideBelow: 'sm',
    cell: (person) => formatNumber(person.tokens),
  },
  {
    id: 'cost',
    header: 'Estimated cost',
    align: 'right',
    cell: (person) => formatMoney(person.cost),
  },
]

function Facts({ tracked: key }: { tracked: KeyTracking }) {
  const [added] = useState(() => formatDate(key.added_at))
  return (
    <FactList
      className="-mt-2.5"
      facts={[
        {
          label: 'Connection',
          value: <ConnectionBadge status={key.connection_status} enabled={key.is_enabled} />,
          note:
            key.last_failure_at && key.last_failure_category
              ? `Last failure ${formatAgo(key.last_failure_at)}: ${FAILURES[key.last_failure_category].label.toLowerCase()}`
              : undefined,
        },
        {
          label: 'Last used',
          value: key.last_used_at ? formatAgo(key.last_used_at) : 'Never',
        },
        {
          label: 'Calls today',
          value: formatNumber(key.calls_today),
          note: `${formatNumber(key.calls_last_hour)} in the last hour`,
        },
        {
          label: 'All calls',
          value: formatNumber(key.calls),
          note: `Since ${added}. ${formatNumber(key.failed)} failed (${formatPercent(key.failed, key.calls)}), ${formatNumber(key.rate_limited)} of them because a limit was reached`,
        },
        {
          label: 'Tokens',
          value: formatNumber(key.input_tokens + key.output_tokens),
          note: `${formatNumber(key.input_tokens)} in, ${formatNumber(key.output_tokens)} out`,
        },
        {
          label: 'Estimated cost',
          value: formatMoney(key.cost),
          note: [
            `${formatMoney(key.cost_per_day)} a day in the last week.`,
            key.requests_without_cost > 0 &&
              `Without ${countOf(key.requests_without_cost, 'request')} whose cost is not known.`,
          ]
            .filter(Boolean)
            .join(' '),
        },
      ]}
    />
  )
}

const dayLabel = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

function DaysChart({ days }: { days: KeyTracking['days'] }) {
  const buckets = (of: (day: KeyTracking['days'][number]) => number) =>
    days.map((one) => ({
      key: one.day,
      label: dayLabel.format(new Date(`${one.day}T00:00:00Z`)),
      value: of(one),
    }))
  const empty = 'Not used in the last 30 days.'
  return (
    <BarChart
      name="Show in the chart"
      first="calls"
      measures={{
        calls: {
          label: 'Calls',
          buckets: buckets((day) => day.calls),
          show: formatNumber,
          empty,
        },
        failed: {
          label: 'Failed calls',
          buckets: buckets((day) => day.failed),
          show: formatNumber,
          empty: 'No call has failed in the last 30 days.',
        },
        tokens: {
          label: 'Tokens',
          buckets: buckets((day) => day.tokens),
          show: formatNumber,
          empty,
        },
        cost: {
          label: 'Estimated cost',
          buckets: buckets((day) => Number(day.cost)),
          show: (value) => formatMoney(value),
          empty: 'No call in the last 30 days has a known cost.',
        },
      }}
    />
  )
}
