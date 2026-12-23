import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FactList } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/states'
import { StatusBadge, type StatusTone } from '@/components/ui/status-badge'
import { FAILURES } from '@/features/providers/labels'
import { formatDateTime, formatMoney, formatNumber, humanize } from '@/lib/format'
import type { useListParams } from '@/lib/use-list-params'
import { useUsage, type UsageRecord, type UsageSummary } from './api'
import { readTaskKey, taskKey, taskLabel } from './tasks'

export const PAGE_SIZE = 25
const STATUS: Record<Schema<'UsageStatus'>, { tone: StatusTone; label: string }> = {
  SUCCESS: { tone: 'success', label: 'Succeeded' },
  FAILED: { tone: 'danger', label: 'Failed' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
  REJECTED: { tone: 'warning', label: 'Refused' },
}
const STATUSES = ['SUCCESS', 'FAILED', 'CANCELLED', 'REJECTED'] as const

/** Reasons that are ours rather than a provider's. */
const REASONS: Record<string, string> = {
  CLIENT_DISCONNECTED: 'The user stopped it',
  AI_DISABLED: 'AI was turned off',
  BUDGET_EXHAUSTED: 'A budget was used up',
  REQUEST_COST_LIMIT: 'Could have cost more than one request may',
  NO_MODEL_AVAILABLE: 'No usable model in the route',
  MESSAGE_TOO_LONG: 'The message was too long',
  PRICE_UNKNOWN: 'No model with a price',
  INTERNAL_ERROR: 'Error in this system',
  INTERRUPTED: 'Stopped before the end',
}
const isFailure = (value: string): value is Schema<'ErrorCategory'> => value in FAILURES
const reason = (value: string) => (isFailure(value) ? FAILURES[value].label : (REASONS[value] ?? humanize(value)))

const COST_NOTES: Record<Schema<'CostStatus'>, string> = {
  CALCULATED: 'From the provider’s token count and verified prices',
  ESTIMATED: 'An estimate: the token count or the price is not verified',
  UNAVAILABLE: 'Not known. The real amount may be higher than zero',
  NOT_CHARGED: 'No provider did any work',
}

const costText = (record: UsageRecord) =>
  record.estimated_cost === null ? 'Not known' : formatMoney(record.estimated_cost, record.currency)

const COLUMNS: Column<UsageRecord>[] = [
  {
    id: 'time',
    header: 'Time',
    cell: (record) => (
      <>
        {formatDateTime(record.created_at)}
        <span className="block text-xs wrap-anywhere text-muted lg:hidden">{record.user_email}</span>
      </>
    ),
  },
  {
    id: 'result',
    header: 'Result',
    cell: (record) => (
      <>
        <StatusBadge tone={STATUS[record.status].tone}>{STATUS[record.status].label}</StatusBadge>
        {record.error_category && <span className="block text-xs text-muted">{reason(record.error_category)}</span>}
        {record.used_fallback && <span className="block text-xs text-muted">By a fallback model</span>}
      </>
    ),
  },
  {
    id: 'kind',
    header: 'Kind',
    hideBelow: 'md',
    cell: (record) => (
      <>
        {taskLabel(record.task_type, record.category)}
        {record.language && <span className="block text-xs text-muted">{record.language}</span>}
      </>
    ),
  },
  { id: 'user', header: 'User', hideBelow: 'lg', cell: (record) => <span className="wrap-anywhere">{record.user_email}</span> },
  {
    id: 'model',
    header: 'Model',
    hideBelow: 'md',
    cell: (record) => record.model_name ?? <span className="text-muted">None</span>,
  },
  {
    id: 'tokens',
    header: 'Tokens',
    align: 'right',
    hideBelow: 'sm',
    cell: (record) => (record.total_tokens === null ? <span className="text-muted">None</span> : formatNumber(record.total_tokens)),
  },
  { id: 'cost', header: 'Cost', align: 'right', hideBelow: 'sm', cell: costText },
]

type Props = { since: string; summary: UsageSummary; list: ReturnType<typeof useListParams> }

export function RequestLog({ since, summary, list }: Props) {
  const filters = {
    status: list.pick('status', STATUSES),
    provider_id: list.get('provider_id'),
    model_id: list.get('model_id'),
    user_id: list.get('user_id'),
  }
  const kind = list.get('kind')
  const filtered = kind !== '' || Object.values(filters).some(Boolean)
  const query = useUsage({ since, ...filters, ...readTaskKey(kind), limit: PAGE_SIZE, offset: list.offset })
  const options = (groups: UsageSummary['by_user']) =>
    groups.flatMap(({ id, name }) => (id ? [{ value: id, label: name }] : []))
  const clear = () => list.setFilters({ status: '', kind: '', provider_id: '', model_id: '', user_id: '' })

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 pb-4 lg:grid-cols-5">
        <Select
          aria-label="Result"
          value={filters.status}
          onValueChange={(status) => list.setFilters({ status })}
          options={STATUSES.map((value) => ({ value, label: STATUS[value].label }))}
          emptyLabel="Any result"
        />
        <Select
          aria-label="Kind of request"
          value={kind}
          onValueChange={(value) => list.setFilters({ kind: value })}
          options={summary.by_task.map(({ task_type, category }) => ({
            value: taskKey(task_type, category),
            label: taskLabel(task_type, category),
          }))}
          emptyLabel="Every kind"
        />
        <Select
          aria-label="Provider"
          value={filters.provider_id}
          onValueChange={(provider_id) => list.setFilters({ provider_id })}
          options={options(summary.by_provider)}
          emptyLabel="All providers"
        />
        <Select
          aria-label="Model"
          value={filters.model_id}
          onValueChange={(model_id) => list.setFilters({ model_id })}
          options={options(summary.by_model)}
          emptyLabel="All models"
        />
        <Select
          aria-label="User"
          value={filters.user_id}
          onValueChange={(user_id) => list.setFilters({ user_id })}
          options={options(summary.by_user)}
          emptyLabel="All users"
        />
      </div>
      <DataTable
        caption="Requests"
        columns={COLUMNS}
        rows={query.data?.items}
        rowKey={(record) => record.id}
        rowLabel={(record) => `the request of ${formatDateTime(record.created_at)}`}
        detail={(record) => <RequestDetail record={record} />}
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
        stale={query.isPlaceholderData}
        empty={
          filtered ? (
            <EmptyState title="No request matches these filters" action={<Button onClick={clear}>Clear filters</Button>} />
          ) : (
            <EmptyState
              title="This page is past the last request"
              action={<Button onClick={() => list.setPage(1)}>Go to the first page</Button>}
            />
          )
        }
      />
      <Pagination
        page={list.page}
        pageSize={PAGE_SIZE}
        total={query.data?.total ?? 0}
        noun="requests"
        onPageChange={list.setPage}
      />
    </div>
  )
}

const CODE_CHECKS: Record<NonNullable<UsageRecord['code_check']>, string> = {
  SYNTAX_OK: 'No syntax error found',
  SYNTAX_ERROR: 'Has a syntax error',
  NOT_CHECKED: 'Not checked, because there is no parser for it',
}

type Attempt = { provider: string; model: string; error: string | null; latency_ms: number }

function RequestDetail({ record }: { record: UsageRecord }) {
  const attempts = record.attempts as unknown as Attempt[]
  const tokens =
    record.input_tokens === null
      ? 'None'
      : `${formatNumber(record.input_tokens)} in, ${formatNumber(record.output_tokens ?? 0)} out`
  return (
    <FactList
      className="max-w-2xl"
      facts={[
        {
          label: 'Kind',
          value: taskLabel(record.task_type, record.category),
          note: record.prompt_template && `Instructions ${record.prompt_template}`,
        },
        ...(record.task_type === 'CODING'
          ? [
              { label: 'Programming language', value: record.language ?? 'Not chosen' },
              { label: 'Code in the answer', value: record.code_check ? CODE_CHECKS[record.code_check] : 'None', note: 'Never compiled or run' },
            ]
          : []),
        { label: 'Model', value: record.model_name ?? 'None', note: record.provider_name },
        { label: 'Tokens', value: tokens, note: record.token_source === 'ESTIMATED' && 'Estimated from the text' },
        { label: 'Cost', value: costText(record), note: COST_NOTES[record.cost_status] },
        {
          label: 'Counted against budgets',
          value: formatMoney(record.budget_charge, record.currency),
          note: 'The cost with a safety margin. A stopped request or an unknown cost counts for more, as a precaution',
        },
        { label: 'Took', value: `${formatNumber(record.latency_ms)} ms`, note: record.is_streamed && 'Streamed' },
        {
          label: attempts.length === 1 ? 'Call to a provider' : 'Calls to providers',
          value:
            attempts.length === 0 ? (
              'None'
            ) : (
              <ol className="space-y-1">
                {attempts.map((attempt, index) => (
                  <li key={index}>
                    {attempt.provider}, {attempt.model}: {attempt.error ? reason(attempt.error) : 'Answered'} after{' '}
                    {formatNumber(attempt.latency_ms)} ms
                  </li>
                ))}
              </ol>
            ),
        },
        { label: 'Request ID', value: record.request_id },
      ]}
    />
  )
}
