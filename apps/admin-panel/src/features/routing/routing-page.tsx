import type { Schema } from '@quickassist/shared-types'
import { PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { useModels } from '@/features/models/api'
import { useSettings } from '@/features/settings/api'
import { useRoutes, type Route } from './api'
import { RouteForm } from './route-form'

const TASKS: Record<Schema<'TaskType'>, { title: string; description: string }> = {
  GENERAL_TEXT: { title: 'Text questions', description: 'Questions, and work on selected text or a page.' },
  CODING: { title: 'Coding', description: 'Programming problems, and work on code.' },
  IMAGE: { title: 'Images', description: 'Questions about pictures. Only models marked “Reads images” are offered.' },
  MEETING_STT: { title: 'Meetings', description: 'Turning speech into text' },
  RESUME: { title: 'Resumes', description: 'Help with resumes' },
}

export function Component() {
  const routes = useRoutes()
  const models = useModels()
  const settings = useSettings()
  const error = routes.error ?? models.error ?? settings.error
  const retry = () => void Promise.all([routes, models, settings].map((query) => query.refetch()))

  return (
    <>
      <PageHeader
        title="Model Routing"
        description="Which model answers first, and which ones take over when it fails."
      />
      {routes.data && models.data && settings.data ? (
        <>
          {routes.data
            .filter((route) => route.is_available)
            .map((route) => (
              <Section key={route.task_type} split {...TASKS[route.task_type]}>
                {/* A new form after each save, so that it starts from what the server stored. */}
                <RouteForm key={route.updated_at} route={route} models={models.data} settings={settings.data} />
              </Section>
            ))}
          <LaterTasks routes={routes.data.filter((route) => !route.is_available)} />
        </>
      ) : error ? (
        <ErrorState
          title="The routes could not be loaded"
          error={error}
          onRetry={retry}
          retrying={routes.isFetching || models.isFetching || settings.isFetching}
        />
      ) : (
        <div className="space-y-4 border-t pt-5">
          <LoadingNote>Loading the routes</LoadingNote>
          <Skeleton className="h-10 max-w-xl" />
          <Skeleton className="h-10 max-w-xl" />
          <Skeleton className="w-1/3" />
        </div>
      )}
    </>
  )
}

function LaterTasks({ routes }: { routes: Route[] }) {
  if (routes.length === 0) return null
  return (
    <Section split title="Later" description="These kinds of request get their own route when the assistant can handle them.">
      <ul className="-mt-2.5 max-w-2xl text-sm">
        {routes.map(({ task_type }) => (
          <li key={task_type} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b py-2.5 last:border-0">
            <span>
              {TASKS[task_type].title}
              <span className="block text-xs text-muted">{TASKS[task_type].description}</span>
            </span>
            <StatusBadge tone="pending">Not available yet</StatusBadge>
          </li>
        ))}
      </ul>
    </Section>
  )
}
