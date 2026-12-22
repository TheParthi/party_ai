import { PageHeader, Section } from '@/components/ui/page'
import { RadioCards } from '@/components/ui/radio-cards'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { useCurrentUser } from '@/lib/session'
import { useSettings } from './api'
import { PasswordForm } from './password-form'
import { ProfileForm } from './profile-form'
import { SystemForm } from './system-form'
import { THEMES, useChangeTheme } from './theme'

export function Component() {
  return (
    <>
      <PageHeader title="Settings" />
      <Section split title="Your profile">
        <ProfileForm />
      </Section>
      <Section split title="Theme" description="Saved to your account, so it follows you to other devices.">
        <ThemeChoice />
      </Section>
      <Section split title="Password" description="Changing it signs you out on every other device.">
        <PasswordForm />
      </Section>
      <Section split title="System" description="These apply to the whole installation and every administrator.">
        <SystemSettings />
      </Section>
    </>
  )
}

function ThemeChoice() {
  const { theme } = useCurrentUser()
  const change = useChangeTheme()
  return (
    <RadioCards label="Theme" value={theme} onValueChange={change.mutate} options={THEMES} className="max-w-xl" />
  )
}

function SystemSettings() {
  const { data, error, refetch, isFetching } = useSettings()
  if (data) return <SystemForm settings={data} />
  if (error) {
    return (
      <ErrorState
        title="The system settings could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
        className="pt-0"
      />
    )
  }
  return (
    <div className="max-w-md space-y-5">
      <LoadingNote>Loading the system settings</LoadingNote>
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  )
}
