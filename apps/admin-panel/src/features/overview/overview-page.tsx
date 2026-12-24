import { Link } from 'react-router'
import type { Schema } from '@quickassist/shared-types'
import { FactList, PageHeader, Section, type Fact } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { ActivityList } from '@/features/audit/activity-list'
import { usePaymentStatus } from '@/features/plans/api'
import { paymentState } from '@/features/plans/online-payment'
import { useSettings } from '@/features/settings/api'
import { missingFrom } from '@/features/website/website-settings'
import { formatNumber, formatTime } from '@/lib/format'
import { useOverview, type Overview } from './api'
import { BudgetPanel } from './budget-panel'
import { MonthSection } from './month-section'
import { ProviderHealthTable } from './provider-health'

const quietLink = 'touch-link text-sm text-muted underline underline-offset-2 hover:text-ink'

export function Component() {
  const { data, error, isError, isFetching, refetch, dataUpdatedAt } = useOverview()
  return (
    <>
      <PageHeader title="Overview" actions={data?.ai_enabled && <StatusBadge tone="success">AI requests are on</StatusBadge>} />
      {data ? (
        <>
          {isError && (
            <p role="status" className="text-sm text-warning">
              These figures are from {formatTime(new Date(dataUpdatedAt))}. The last update failed and will be tried
              again.
            </p>
          )}
          <BudgetPanel budget={data.monthly_budget} month={data.month} now={dataUpdatedAt} />
          <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
            <div className="space-y-8">
              <MonthSection month={data.month} />
              <Section title="Provider health">
                <ProviderHealthTable providers={data.provider_health} />
              </Section>
            </div>
            <div className="space-y-8">
              <SetupSection overview={data} />
              <Section
                title="Recent activity"
                actions={
                  <Link to="/audit-logs" className={quietLink}>
                    All activity
                  </Link>
                }
              >
                <ActivityList entries={data.recent_activity} />
              </Section>
            </div>
          </div>
        </>
      ) : error ? (
        <ErrorState
          title="The overview could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <LoadingOverview />
      )}
    </>
  )
}

function SetupSection({ overview }: { overview: Overview }) {
  const { providers, active_models: models, users } = overview
  const { data: settings, isError } = useSettings()
  const missing = settings ? missingFrom(settings).length : 0
  const payment = usePaymentFact(settings?.online_payment_enabled)
  return (
    <Section title="Setup">
      <FactList
        className="-mt-2.5"
        facts={[
          { label: 'Configured providers', value: providersText(providers), note: providersNote(providers) },
          {
            label: 'Active models',
            value: models > 0 ? formatNumber(models) : 'None',
            note: models === 0 && 'The assistant needs at least one to answer.',
          },
          { label: 'Active users', value: `${formatNumber(users.active)} of ${formatNumber(users.total)}` },
          {
            label: 'Your details on the website',
            value: settings ? (
              missing ? `${missing} missing` : 'Complete'
            ) : isError ? (
              'Could not be loaded'
            ) : (
              <Skeleton className="w-20" />
            ),
            note: missing > 0 && (
              <Link to="/website" className="underline underline-offset-2">
                Enter who runs Party
              </Link>
            ),
          },
          payment,
        ]}
      />
    </Section>
  )
}

/** A shop that cannot take money looks like any other from the inside, so the first page says it. */
function usePaymentFact(on: boolean | undefined): Fact {
  const { data, isError } = usePaymentStatus()
  const label = 'Paying on the website'
  if (!data) return { label, value: isError ? 'Could not be loaded' : <Skeleton className="w-20" /> }
  if (data.mode !== 'OFF' && on === false) return { label, value: 'Turned off' }
  const { tone, title } = paymentState(data)
  return {
    label,
    value: (
      <StatusBadge tone={tone} className="whitespace-normal">
        {title}
      </StatusBadge>
    ),
    note: (data.problem || data.mode === 'OFF') && (
      <Link to="/plans" className="underline underline-offset-2">
        {data.problem ? 'See what helps' : 'Set up Razorpay'}
      </Link>
    ),
  }
}

function providersText({ total, configured }: Schema<'ProviderCounts'>) {
  if (total === 0) return 'None'
  return `${formatNumber(configured)} of ${formatNumber(total)}`
}

function providersNote({ total, enabled }: Schema<'ProviderCounts'>) {
  if (total === 0) return 'A provider is configured once it has an API key.'
  return enabled === total ? undefined : `${formatNumber(enabled)} turned on`
}

function LoadingOverview() {
  return (
    <div className="space-y-8">
      <LoadingNote>Loading the overview</LoadingNote>
      <div className="space-y-5">
        <Skeleton className="h-12 w-4/5 max-w-xl" />
        <Skeleton className="h-10 w-full" />
      </div>
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
        {[0, 1].map((column) => (
          <div key={column} className="space-y-4 border-t pt-5">
            <Skeleton className="h-6 w-40" />
            <Skeleton />
            <Skeleton />
            <Skeleton className="w-2/3" />
          </div>
        ))}
      </div>
    </div>
  )
}
