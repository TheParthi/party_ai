/** What this account may use, and what is ready to be used. */
import { CircleCheck, CircleDashed } from 'lucide-react'
import { ErrorState } from '@ui/states'
import { PlanSummary } from '@/panel/allowance'
import { useConfig } from '@/panel/query'
import { UsageFigures } from '@/panel/views/usage'
import { readyTasks, type TaskType } from '@/shared/ready'

const TASKS: { task: TaskType; name: string }[] = [
  { task: 'GENERAL_TEXT', name: 'Questions and texts' },
  { task: 'IMAGE', name: 'Screenshots' },
  { task: 'CODING', name: 'Code' },
  { task: 'MEETING_STT', name: 'Listening' },
]

export function Plans() {
  const config = useConfig()
  const ready = config.data ? readyTasks(config.data) : []
  return (
    <div className="space-y-6">
      <PlanSummary />
      <section aria-label="What is ready" className="space-y-3">
        <h2 className="text-lg font-semibold">What is ready</h2>
        {config.isError && !config.data ? (
          <ErrorState title="Your server did not answer" error={config.error} onRetry={() => void config.refetch()} retrying={config.isFetching} className="py-0" />
        ) : (
          <ul className="list">
            {TASKS.map(({ task, name }) => {
              const isReady = config.data?.ai_enabled !== false && ready.includes(task)
              const Icon = isReady ? CircleCheck : CircleDashed
              return (
                <li key={task} className="flex min-h-10 items-center gap-3 px-3 text-sm">
                  <Icon aria-hidden className={isReady ? 'size-4.5 text-success' : 'size-4.5 text-muted'} />
                  <span className="flex-1 font-medium">{name}</span>
                  <span className="text-muted">{!config.data ? 'Looking' : isReady ? 'Ready' : config.data.ai_enabled ? 'Not set up' : 'Switched off'}</span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      <UsageFigures />
    </div>
  )
}
