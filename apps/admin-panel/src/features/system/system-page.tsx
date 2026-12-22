import type { Schema } from '@quickassist/shared-types'
import { FactList, PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { useSettings } from '@/features/settings/api'
import { AI_SETTINGS } from './ai-settings'
import { AiSwitch } from './ai-switch'
import { useSystemStatus } from './api'
import { SettingsForm } from './settings-form'

const ENVIRONMENTS: Record<Schema<'Environment'>, string> = {
  development: 'Development',
  test: 'Test',
  production: 'Production',
}

export function Component() {
  const { data, error, refetch, isFetching } = useSystemStatus()
  return (
    <>
      <PageHeader
        title="System Configuration"
        description="Turn AI on or off, and set its limits. Changes apply at once to everyone."
      />
      {data && (
        <Section split title="AI requests" description="The quickest way to stop all spending.">
          <AiSwitch on={data.ai_enabled} />
        </Section>
      )}
      <AiSettings />
      <Section
        split
        title="Installation"
        description="These facts come from the server and change only when it is redeployed."
      >
        {data ? (
          <Installation status={data} />
        ) : error ? (
          <ErrorState
            title="The system status could not be loaded"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
            className="pt-0"
          />
        ) : (
          <div className="max-w-2xl space-y-5">
            <LoadingNote>Loading the system status</LoadingNote>
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} />
            ))}
          </div>
        )}
      </Section>
    </>
  )
}

function AiSettings() {
  const { data, error, refetch, isFetching } = useSettings()
  if (error && !data) {
    return (
      <ErrorState title="The settings could not be loaded" error={error} onRetry={() => void refetch()} retrying={isFetching} />
    )
  }
  return AI_SETTINGS.map((group) => (
    <Section key={group.title} split title={group.title} description={group.description}>
      {data ? (
        <SettingsForm settings={data} fields={group.fields} saveLabel={group.saveLabel} />
      ) : (
        <div className="max-w-md space-y-5">
          <LoadingNote>{`Loading ${group.title.toLowerCase()}`}</LoadingNote>
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      )}
    </Section>
  ))
}

function Installation({ status }: { status: Schema<'SystemStatus'> }) {
  const encrypted = status.credential_encryption === 'configured'
  return (
    <FactList
      className="-mt-2.5 max-w-2xl"
      facts={[
        { label: 'Environment', value: ENVIRONMENTS[status.environment] },
        { label: 'Version', value: status.version },
        { label: 'Database', value: <StatusBadge tone="success">Connected</StatusBadge> },
        {
          label: 'Database schema',
          value: status.schema_revision,
          note: 'The last migration that was applied.',
        },
        {
          label: 'Credential encryption',
          value: encrypted ? (
            <StatusBadge tone="success">Ready</StatusBadge>
          ) : (
            <StatusBadge tone="danger">Not set up</StatusBadge>
          ),
          note: encrypted
            ? 'Provider API keys are encrypted before they are stored.'
            : 'Provider API keys cannot be saved until CREDENTIAL_ENCRYPTION_KEYS is set on the server.',
        },
      ]}
    />
  )
}
