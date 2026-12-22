import type { Schema } from '@quickassist/shared-types'
import { FactList, Section, type Fact } from '@/components/ui/page'
import { SegmentBar } from '@/components/ui/segment-bar'
import { EmptyState } from '@/components/ui/states'
import { countOf, formatDay, formatMoney, formatNumber } from '@/lib/format'

export function MonthSection({ month }: { month: Schema<'MonthUsage'> }) {
  const title = `Requests since ${formatDay(month.since)}`
  if (month.requests === 0) {
    return (
      <Section title={title}>
        <EmptyState title="No requests this month" className="pt-0">
          Successes, failures, tokens and estimated spending appear here after the first request to the assistant.
        </EmptyState>
      </Section>
    )
  }

  const facts: Fact[] = [
    {
      label: 'Tokens',
      value: formatNumber(month.total_tokens),
      note:
        month.requests_without_tokens > 0 &&
        `${countOf(month.requests_without_tokens, 'answer')} came without a token count, so the real number is higher.`,
    },
    {
      label: 'Estimated spending',
      value: formatMoney(month.estimated_cost, month.currency),
      note:
        month.requests_without_cost > 0 &&
        `The cost of ${countOf(month.requests_without_cost, 'request')} is not known, so the real amount may be higher.`,
    },
  ]
  return (
    <Section title={title} actions={<p className="text-lg font-semibold">{countOf(month.requests, 'request')}</p>}>
      <SegmentBar
        label="Requests by result"
        segments={[
          { label: 'Succeeded', value: month.succeeded, color: 'bg-success' },
          { label: 'Failed', value: month.failed, color: 'bg-danger' },
          { label: 'Cancelled', value: month.cancelled, color: 'bg-control', note: 'Stopped by the user' },
          { label: 'Refused', value: month.rejected, color: 'bg-warning-fill', note: 'Stopped by a limit or a setting' },
        ]}
      />
      <FactList facts={facts} className="mt-2 border-t" />
    </Section>
  )
}
