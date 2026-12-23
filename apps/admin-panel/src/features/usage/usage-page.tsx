import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FactList, PageHeader, Section } from '@/components/ui/page'
import { SegmentBar } from '@/components/ui/segment-bar'
import { Select } from '@/components/ui/select'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, Notice } from '@/components/ui/states'
import { useSettings } from '@/features/settings/api'
import { countOf, formatMoney, formatNumber } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { useBudgets, useUsageSummary, type UsageSummary } from './api'
import { BudgetDialog } from './budget-dialog'
import { BudgetList } from './budget-list'
import { PAGE_SIZE, RequestLog } from './request-log'
import { SpendingChart } from './spending-chart'
import { taskKey, taskLabel } from './tasks'

const DAYS = [1, 7, 30, 90, 365]
const periodLabel = (days: number) => (days === 1 ? 'Last 24 hours' : `Last ${days} days`)

export function Component() {
  const list = useListParams(PAGE_SIZE)
  const settings = useSettings()
  // The end of every period is the moment the page opened, so that its parts show the same requests.
  const [opened] = useState(() => Date.now())
  const chosen = Number(list.pick('days', DAYS.map(String))) || settings.data?.usage_period_days
  const days = chosen ?? (settings.error ? 30 : undefined)
  const since = days ? new Date(opened - days * 86_400_000).toISOString() : ''
  const summary = useUsageSummary(since)
  const options = [...new Set([...DAYS, days ?? 30])].sort((a, b) => a - b)

  return (
    <>
      <PageHeader
        title="Usage & Billing"
        description="Costs are estimates from the prices you entered. Your provider’s invoice is what you pay."
      />
      <Budgets />
      <Section
        title="Usage"
        actions={
          <Select
            aria-label="Period"
            value={days ? String(days) : ''}
            onValueChange={(value) => list.setFilters({ days: value })}
            options={options.map((value) => ({ value: String(value), label: periodLabel(value) }))}
            className="w-44"
          />
        }
      >
        {summary.data ? (
          summary.data.totals.requests === 0 ? (
            <EmptyState title="No requests in this period" className="pt-0">
              Requests, tokens and costs appear here after someone asks the assistant a question.
            </EmptyState>
          ) : (
            <Usage summary={summary.data} />
          )
        ) : summary.error ? (
          <ErrorState
            title="The usage could not be loaded"
            error={summary.error}
            onRetry={() => void summary.refetch()}
            retrying={summary.isFetching}
            className="pt-0"
          />
        ) : (
          <div className="space-y-4">
            <LoadingNote>Loading the usage</LoadingNote>
            <Skeleton className="h-44" />
            <Skeleton className="w-1/2" />
          </div>
        )}
      </Section>
      {summary.data && summary.data.totals.requests > 0 && (
        <Section title="Requests" description="What was asked is never shown here.">
          <RequestLog since={since} summary={summary.data} list={list} />
        </Section>
      )}
    </>
  )
}

function Budgets() {
  const [editing, setEditing] = useState(false)
  const { data, error, refetch, isFetching } = useBudgets()
  const hasTotalLimit = data?.limits.some((limit) => limit.scope === 'GLOBAL' && limit.is_enabled)
  return (
    <Section
      title="Budgets"
      actions={
        data && (
          <Button variant="primary" onClick={() => setEditing(true)}>
            Change budgets
          </Button>
        )
      }
    >
      {data ? (
        <div className="space-y-4">
          {!hasTotalLimit && (
            <Notice tone="warning">Nothing limits what everyone spends together. Set a limit for a month or a day.</Notice>
          )}
          {data.limits.length > 0 && <BudgetList budgets={data.limits} />}
          {data.unpriced_enabled_models > 0 && (
            <Notice tone="warning">
              {countOf(data.unpriced_enabled_models, 'model')} in use without a known cost. A fixed allowance counts
              instead, so the budget is less exact. Enter the prices under AI Models.
            </Notice>
          )}
          <p className="max-w-prose text-sm text-muted">
            {data.safety_margin_percent > 0 && `Every cost counts with a margin of ${data.safety_margin_percent}%, and a stopped request counts in full. `}
            These limits stop this system. Set a spending limit at your provider as well.
          </p>
          <BudgetDialog budgets={data.limits} open={editing} onOpenChange={setEditing} />
        </div>
      ) : error ? (
        <ErrorState
          title="The budgets could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
          className="pt-0"
        />
      ) : (
        <div className="space-y-3">
          <LoadingNote>Loading the budgets</LoadingNote>
          <Skeleton className="w-1/3" />
          <Skeleton className="h-2.5" />
        </div>
      )}
    </Section>
  )
}

function Usage({ summary }: { summary: UsageSummary }) {
  const { totals, currency } = summary
  return (
    <div className="space-y-8">
      <SpendingChart summary={summary} />
      <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
        <FactList
          className="-mt-2.5"
          facts={[
            {
              label: 'Estimated cost',
              value: formatMoney(totals.estimated_cost, currency),
              note:
                totals.requests_without_cost > 0 &&
                `Without ${countOf(totals.requests_without_cost, 'request')} whose cost is not known`,
            },
            {
              label: 'Tokens',
              value: formatNumber(totals.total_tokens),
              note: `${formatNumber(totals.input_tokens)} in, ${formatNumber(totals.output_tokens)} out`,
            },
            {
              label: 'Average time',
              value: totals.average_latency_ms === null ? 'Not measured' : `${formatNumber(totals.average_latency_ms)} ms`,
            },
            { label: 'Answered by a fallback', value: formatNumber(totals.fallback_requests) },
          ]}
        />
        <SegmentBar
          label="Requests by result"
          segments={[
            { label: 'Succeeded', value: totals.succeeded, color: 'bg-success' },
            { label: 'Failed', value: totals.failed, color: 'bg-danger' },
            { label: 'Cancelled', value: totals.cancelled, color: 'bg-control', note: 'Stopped by the user' },
            { label: 'Refused', value: totals.rejected, color: 'bg-warning-fill', note: 'Stopped by a limit or a setting' },
          ]}
        />
      </div>
      <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
        <Breakdown
          title="By kind of request"
          groups={summary.by_task.map(({ task_type, category, totals }) => ({
            id: taskKey(task_type, category),
            name: taskLabel(task_type, category),
            totals,
          }))}
          currency={currency}
        />
        <Breakdown title="By provider" groups={summary.by_provider} currency={currency} />
        <Breakdown title="By model" groups={summary.by_model} currency={currency} />
        <Breakdown title="By user" groups={summary.by_user} currency={currency} />
      </div>
    </div>
  )
}

type BreakdownProps = { title: string; groups: UsageSummary['by_user']; currency: string }

function Breakdown({ title, groups, currency }: BreakdownProps) {
  return (
    <table className="w-full text-sm">
      <caption className="pb-1 text-left font-medium">{title}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Estimated cost</th>
        </tr>
      </thead>
      <tbody>
        {groups.map(({ id, name, totals }) => (
          <tr key={id ?? 'none'} className="border-t">
            <th scope="row" className="py-2 pr-3 text-left font-normal wrap-anywhere">
              {name}
              <span className="block text-xs text-muted">{countOf(totals.requests, 'request')}</span>
            </th>
            <td className="py-2 text-right align-top tabular-nums">
              {totals.requests_without_cost > 0 && Number(totals.estimated_cost) === 0
                ? 'Not known'
                : formatMoney(totals.estimated_cost, currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
