import { useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { EmptyState, Notice } from '@/components/ui/states'
import { StatusBadge } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import type { Model } from '@/features/models/api'
import type { RuntimeSettings } from '@/features/settings/api'
import { ApiError } from '@/lib/http'
import { useSaveRoute, type Route } from './api'

const MAX_MODELS = 5
const SWITCH: Partial<Record<Route['task_type'], string>> = {
  GENERAL_TEXT: 'Answer text questions',
  IMAGE: 'Answer questions about pictures',
  CODING: 'Answer coding questions',
}
type Props = { route: Route; models: Model[]; settings: RuntimeSettings }

/** Reads an optional whole number. Undefined means it is not valid. */
function readNumber(text: string, min: number, max: number): number | null | undefined {
  if (text.trim() === '') return null
  const value = Number(text)
  return /^\d+$/.test(text.trim()) && value >= min && value <= max ? value : undefined
}

export function RouteForm({ route, models, settings }: Props) {
  const save = useSaveRoute(route.task_type)
  const [enabled, setEnabled] = useState(route.is_enabled)
  const [chosen, setChosen] = useState(route.targets.map((target) => target.model_id))
  const [timeout, setTimeoutText] = useState(route.timeout_seconds?.toString() ?? '')
  const [retries, setRetries] = useState(route.max_retries?.toString() ?? '')
  const [checked, setChecked] = useState(false)

  const seconds = readNumber(timeout, 1, 300)
  const tries = readNumber(retries, 0, 5)
  const nothingChosen = enabled && chosen.length === 0
  const changed =
    enabled !== route.is_enabled ||
    chosen.join() !== route.targets.map((target) => target.model_id).join() ||
    timeout !== (route.timeout_seconds?.toString() ?? '') ||
    retries !== (route.max_retries?.toString() ?? '')

  // The backend names the row it refuses: "model_ids.1".
  const refusals = save.error instanceof ApiError ? save.error.fields : []
  const refusalAt = (index: number) => refusals.find((problem) => problem.field === `model_ids.${index}`)?.message
  const isSaved = chosen.join() === route.targets.map((target) => target.model_id).join()
  const problemAt = (index: number) =>
    refusalAt(index) ?? (isSaved ? (route.targets[index]?.problem ?? undefined) : undefined)

  function change(next: string[]) {
    setChosen(next)
    save.reset()
  }
  function move(index: number, by: number) {
    const next = [...chosen]
    const [moved] = next.splice(index, 1)
    if (moved) next.splice(index + by, 0, moved)
    change(next)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    if (seconds === undefined || tries === undefined || nothingChosen) return
    try {
      // Awaited, because the page replaces this form after a save and callbacks of `mutate` would be dropped.
      await save.mutateAsync({
        is_enabled: enabled,
        model_ids: chosen,
        timeout_seconds: seconds,
        max_retries: tries,
        required_capabilities: route.required_capabilities,
      })
      toast.success('Route saved. It applies to the next request.')
    } catch {
      // The form shows the reason.
    }
  }

  const canAnswer = (model: Model) => route.task_type !== 'IMAGE' || model.supports_image_input
  const usable = models.filter((model) => model.is_enabled && canAnswer(model) && !chosen.includes(model.id))
  const nameOf = (id: string) => models.find((model) => model.id === id)

  if (models.length === 0) {
    return (
      <EmptyState
        title="No model to choose from"
        className="pt-0"
        action={
          <Button variant="primary" asChild>
            <Link to="/models">Go to AI Models</Link>
          </Button>
        }
      >
        Add a model and turn it on. Then decide here when it answers.
      </EmptyState>
    )
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="max-w-2xl space-y-6">
      <label className="flex min-h-11 items-center justify-between gap-4 text-sm">
        <span>
          <span className="block font-medium">{SWITCH[route.task_type]}</span>
          <span className="block text-muted">When this is off, these questions are refused.</span>
        </span>
        <Switch
          checked={enabled}
          onCheckedChange={(on) => {
            setEnabled(on)
            save.reset()
          }}
        />
      </label>

      <div className="space-y-3">
        <h3 className="text-sm font-medium">Models in order</h3>
        {chosen.length > 0 && (
          <ol className="border-t">
            {chosen.map((id, index) => {
              const model = nameOf(id)
              const name = model?.display_name ?? 'Unknown model'
              const problem = problemAt(index)
              return (
                <li key={id} className="flex items-start gap-3 border-b py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs text-muted">
                      {index === 0 ? 'Answers first' : index === 1 ? 'Takes over if it fails' : 'Then'}
                    </span>
                    <span className="font-medium wrap-anywhere">{name}</span>
                    <span className="block text-xs text-muted">{model?.provider_name}</span>
                    {problem && (
                      <StatusBadge tone="warning" className="mt-1 items-start whitespace-normal">
                        {problem.replace(`${name}: `, '')} Requests skip it.
                      </StatusBadge>
                    )}
                  </div>
                  <div className="flex shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      aria-label={`Move ${name} up`}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={index === chosen.length - 1}
                      aria-label={`Move ${name} down`}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${name}`}
                      onClick={() => change(chosen.filter((other) => other !== id))}
                    >
                      <X aria-hidden />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
        {chosen.length < MAX_MODELS && usable.length > 0 && (
          <Select
            aria-label={chosen.length === 0 ? 'First model' : 'Add a fallback model'}
            value=""
            placeholder={chosen.length === 0 ? 'Choose the model that answers first' : 'Add a fallback model'}
            onValueChange={(id) => id && change([...chosen, id])}
            options={usable.map((model) => ({
              value: model.id,
              label: model.display_name,
              description: model.provider_name,
            }))}
          />
        )}
        {usable.length === 0 && (
          <p className="text-sm text-muted">
            {chosen.length === 0 ? 'No model is turned on yet. ' : 'Every model that is turned on is in this list. '}
            <Link to="/models" className="touch-link text-ink underline underline-offset-2">
              Manage models
            </Link>
          </p>
        )}
        {chosen.length === 1 && (
          <Notice>There is no fallback. If this model fails, the question fails.</Notice>
        )}
        {checked && nothingChosen && <FormError message="Choose a model, or turn the route off." />}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Wait at most"
          optional
          hint={`Empty uses the system default, ${settings.request_timeout_seconds} seconds. A silent model then gives way to the next one after 15 seconds, or 30 for programming.`}
          error={seconds === undefined ? 'Enter a whole number from 1 to 300.' : undefined}
        >
          {(control) => (
            <Input
              {...control}
              value={timeout}
              onChange={(event) => setTimeoutText(event.target.value)}
              inputMode="numeric"
              suffix="seconds"
              autoComplete="off"
            />
          )}
        </Field>
        <Field
          label="Extra tries for each model"
          optional
          hint={`After a temporary error. Empty uses the system default, ${settings.max_retries}, but at most 1 while another model is left.`}
          error={tries === undefined ? 'Enter a whole number from 0 to 5.' : undefined}
        >
          {(control) => (
            <Input
              {...control}
              value={retries}
              onChange={(event) => setRetries(event.target.value)}
              inputMode="numeric"
              autoComplete="off"
            />
          )}
        </Field>
      </div>

      <FormError message={save.error?.message} />
      <Button type="submit" variant="primary" pending={save.isPending} disabled={!changed}>
        Save route
      </Button>
    </form>
  )
}
