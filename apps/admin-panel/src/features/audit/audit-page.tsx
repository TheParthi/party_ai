import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Input, SearchInput } from '@/components/ui/input'
import { FactList, PageHeader, type Fact } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { formatDate, formatDateTime, formatTime, humanize } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { ACTION_LABELS, actionLabel, actorOf, describeDetails } from './actions'
import { useAuditLogs, type AuditEntry } from './api'

const PAGE_SIZE = 25
const ACTIONS = Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label }))
const OUTCOMES = [
  { value: 'SUCCESS', label: 'Succeeded' },
  { value: 'FAILURE', label: 'Failed' },
] as const

const COLUMNS: Column<AuditEntry>[] = [
  {
    id: 'action',
    header: 'Action',
    cell: (entry) => (
      <>
        <span className="font-medium">{actionLabel(entry.action, entry.outcome)}</span>
        <span className="block text-xs wrap-anywhere text-muted sm:hidden">{actorOf(entry)}</span>
      </>
    ),
  },
  {
    id: 'actor',
    header: 'By',
    hideBelow: 'sm',
    cell: (entry) => <span className="wrap-anywhere">{actorOf(entry)}</span>,
  },
  {
    id: 'outcome',
    header: 'Result',
    hideBelow: 'md',
    cell: (entry) => <OutcomeBadge outcome={entry.outcome} />,
  },
  {
    id: 'time',
    header: 'Time',
    align: 'right',
    cell: (entry) => (
      <time dateTime={entry.created_at}>
        <span className="whitespace-nowrap">{formatDate(entry.created_at)},</span>{' '}
        <span className="whitespace-nowrap">{formatTime(entry.created_at)}</span>
      </time>
    ),
  },
]

export function Component() {
  const list = useListParams(PAGE_SIZE)
  const filters = {
    action: list.pick('action', Object.keys(ACTION_LABELS)),
    outcome: list.pick('outcome', ['SUCCESS', 'FAILURE']),
    actor: list.get('actor'),
    since: list.get('from'),
    until: list.get('to'),
  }
  const filtered = Object.values(filters).some(Boolean)
  const query = useAuditLogs({
    ...filters,
    since: startOfDay(filters.since),
    until: startOfDay(filters.until, 1),
    limit: PAGE_SIZE,
    offset: list.offset,
  })
  const total = query.data?.total ?? 0

  return (
    <>
      <PageHeader title="Audit Logs" description="Sign-ins and changes made in this console. Entries cannot be edited." />
      <div>
        <div className="grid grid-cols-2 gap-3 pb-5 lg:grid-cols-[minmax(12rem,1fr)_14rem_9rem_auto_auto]">
          <SearchInput
            label="Search by the email of the person"
            placeholder="Email"
            value={filters.actor}
            onSearch={(actor) => list.setFilters({ actor })}
            className="max-lg:col-span-2"
          />
          <Select
            aria-label="Action"
            value={filters.action}
            onValueChange={(action) => list.setFilters({ action })}
            options={ACTIONS}
            emptyLabel="All actions"
          />
          <Select
            aria-label="Result"
            value={filters.outcome}
            onValueChange={(outcome) => list.setFilters({ outcome })}
            options={OUTCOMES}
            emptyLabel="All results"
          />
          <DateFilter key={`from-${filters.since}`} label="From" value={filters.since} max={filters.until} onChange={(from) => list.setFilters({ from })} />
          <DateFilter key={`to-${filters.until}`} label="To" value={filters.until} min={filters.since} onChange={(to) => list.setFilters({ to })} />
        </div>
        <DataTable
          caption="Audit entries"
          columns={COLUMNS}
          rows={query.data?.items}
          rowKey={(entry) => entry.id}
          rowLabel={(entry) => `${actionLabel(entry.action, entry.outcome)}, ${formatDateTime(entry.created_at)}`}
          detail={(entry) => <EntryDetail entry={entry} />}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          stale={query.isPlaceholderData}
          loadingRows={8}
          empty={
            filtered ? (
              <EmptyState
                title="No entry matches these filters"
                action={<Button onClick={list.clear}>Clear filters</Button>}
              />
            ) : total > 0 ? (
              <EmptyState
                title="This page is past the last entry"
                action={<Button onClick={() => list.setPage(1)}>Go to the first page</Button>}
              />
            ) : (
              <EmptyState title="Nothing recorded yet">Sign-ins and changes appear here as they happen.</EmptyState>
            )
          }
        />
        <Pagination page={list.page} pageSize={PAGE_SIZE} total={total} noun="audit entries" onPageChange={list.setPage} />
      </div>
    </>
  )
}

export function OutcomeBadge({ outcome }: { outcome: AuditEntry['outcome'] }) {
  return outcome === 'SUCCESS' ? (
    <StatusBadge tone="success">Succeeded</StatusBadge>
  ) : (
    <StatusBadge tone="danger">Failed</StatusBadge>
  )
}

function EntryDetail({ entry }: { entry: AuditEntry }) {
  const facts: Fact[] = [
    { label: 'Result', value: <OutcomeBadge outcome={entry.outcome} /> },
    ...describeDetails(entry.details),
  ]
  // An account that is gone has no page any more.
  if (entry.resource_type && entry.resource_id && entry.action !== 'user.deleted') {
    const target =
      entry.resource_type === 'user' ? (
        <Link to={`/users/${entry.resource_id}`} className="underline underline-offset-2">
          Open user
        </Link>
      ) : entry.resource_id === 'system' ? undefined : (
        entry.resource_id
      )
    if (target) facts.push({ label: humanize(entry.resource_type), value: target })
  }
  if (entry.ip_address) facts.push({ label: 'IP address', value: entry.ip_address })
  if (entry.request_id) facts.push({ label: 'Request ID', value: entry.request_id })
  return <FactList facts={facts} className="max-w-xl rounded-control bg-sunken px-4 py-1" />
}

type DateFilterProps = { label: string; value: string; min?: string; max?: string; onChange: (value: string) => void }

/** Applies when the field is left or Enter is pressed: a date typed by keyboard passes through other dates. */
function DateFilter({ label, value, min, max, onChange }: DateFilterProps) {
  const [draft, setDraft] = useState(value)
  const commit = () => draft !== value && onChange(draft)
  return (
    <Input
      type="date"
      className="max-sm:col-span-2"
      prefix={label}
      aria-label={`${label} date`}
      value={draft}
      min={min || undefined}
      max={max || undefined}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  )
}

/** Midnight at the start of a chosen day in this browser's timezone, optionally some days later. */
function startOfDay(value: string, plusDays = 0) {
  const start = new Date(`${value}T00:00`)
  if (Number.isNaN(start.getTime())) return undefined
  start.setDate(start.getDate() + plusDays)
  return start.toISOString()
}
