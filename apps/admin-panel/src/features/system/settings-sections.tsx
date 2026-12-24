import { Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { useSettings } from '@/features/settings/api'
import { SettingsForm, type SettingsGroup } from './settings-form'

type Props = {
  groups: SettingsGroup[]
  /** What the change does, once it is saved. */
  saved?: string
}

/** Groups of settings, each a part of the page: what it is about at the left, the form at the right. */
export function SettingsSections({ groups, saved }: Props) {
  const { data, error, refetch, isFetching } = useSettings()
  if (error && !data) {
    return (
      <ErrorState
        title="The settings could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    )
  }
  return groups.map((group) => (
    <Section key={group.title} split title={group.title} description={group.description}>
      {data ? (
        <SettingsForm settings={data} fields={group.fields} saveLabel={group.saveLabel} saved={saved} />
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
