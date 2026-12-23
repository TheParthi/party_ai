import { useQuery } from '@tanstack/react-query'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@ui/button'
import { LoadingNote, Skeleton } from '@ui/skeleton'
import { ErrorState, Notice } from '@ui/states'
import { StatusBadge } from '@ui/status-badge'
import { api } from '@/api/client'
import type { TaskType } from '@/shared/ready'
import { ViewPage } from '../header'
import { MODELS, useConfig } from '../query'

const TASKS: { task: TaskType; name: string; use: string }[] = [
  { task: 'GENERAL_TEXT', name: 'Questions and text', use: 'Ask and Text' },
  { task: 'IMAGE', name: 'Pictures', use: 'Image, and reading text from a picture' },
  { task: 'CODING', name: 'Code', use: 'Code' },
]

/** Which models answer, and what is not set up. The choice itself belongs to the administrator. */
export default function ModelsView() {
  const config = useConfig()
  const models = useQuery({ queryKey: MODELS, queryFn: () => api.get<Schema<'TaskModel'>[]>('/assistant/models') })
  const check = () => void Promise.all([config.refetch(), models.refetch()])
  return (
    <ViewPage title="Models">
      <div className="space-y-4">
        <p className="max-w-prose text-sm text-muted">
          An administrator chooses the models and keeps the providers' keys on the server. No key is ever on this computer.
        </p>
        {config.data?.ai_enabled === false && <Notice tone="warning">AI is switched off for everyone. An administrator can switch it on again.</Notice>}
        {models.isPending && <Loading />}
        {models.isError && !models.data && (
          <ErrorState title="The models could not be loaded" error={models.error} onRetry={check} retrying={models.isFetching} />
        )}
        {models.data && (
          <>
            <ul className="border-t">
              {TASKS.map((task) => (
                <Task key={task.task} {...task} models={models.data.filter((model) => model.task_type === task.task)} />
              ))}
            </ul>
            <Button size="sm" pending={models.isFetching} onClick={check}>
              Check again
            </Button>
          </>
        )}
      </div>
    </ViewPage>
  )
}

function Task({ name, use, models }: { name: string; use: string; models: Schema<'TaskModel'>[] }) {
  const [first, ...others] = models
  return (
    <li className="space-y-1 border-b py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="font-semibold">{name}</h2>
        {first ? <StatusBadge tone="success">Ready</StatusBadge> : <StatusBadge tone="neutral">Not set up</StatusBadge>}
      </div>
      {first ? (
        <>
          <p className="text-sm wrap-anywhere">
            {first.model} <span className="text-muted">from {first.provider}</span>
          </p>
          {others.length > 0 && (
            <p className="text-sm wrap-anywhere text-muted">If it fails: {others.map(({ model, provider }) => `${model} from ${provider}`).join(', then ')}</p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">An administrator can choose a model in the console, under Model Routing.</p>
      )}
      <p className="text-xs text-muted">Used by {use}</p>
    </li>
  )
}

function Loading() {
  return (
    <div className="space-y-5 border-t pt-4">
      <LoadingNote>Loading the models</LoadingNote>
      {['w-2/5', 'w-3/5', 'w-1/2'].map((width) => (
        <Skeleton key={width} className={width} />
      ))}
    </div>
  )
}
