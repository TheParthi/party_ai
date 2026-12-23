import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@ui/button'
import { Checkbox } from '@ui/checkbox'
import { Field, FormError } from '@ui/field'
import { RadioCards } from '@ui/radio-cards'
import { ErrorState, Notice } from '@ui/states'
import { Textarea } from '@ui/textarea'
import type { Listener } from '@/platform'
import { getBackendUrl } from '@/api/session'
import { useConfig } from '../query'
import { meeting, useMeeting } from './store'

const MAX_NOTES = 4_000

type Props = {
  listener: Listener
  /** Back to what was said before. */
  onBack?: () => void
  onStart: () => void
}

export function MeetingSetup({ listener, onBack, onStart }: Props) {
  const config = useConfig()
  if (config.isPending) return <p className="text-sm text-muted">Asking your server what it can do</p>
  if (!config.data) return <ErrorState title="Your server did not answer" error={config.error} onRetry={() => void config.refetch()} retrying={config.isFetching} className="py-0" />
  if (!config.data.speech) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-base font-semibold">Your server cannot listen yet.</p>
        <p className="text-muted">
          It turns speech into text itself, with a model that an administrator installs once. The guide for administrators says how, under “Speech”.
        </p>
        <Button size="sm" pending={config.isFetching} onClick={() => void config.refetch()}>
          Check again
        </Button>
      </div>
    )
  }
  return <Form listener={listener} onBack={onBack} onStart={onStart} languages={config.data.speech.languages} canSuggest={config.data.ready.includes('GENERAL_TEXT')} />
}

function Form({ listener, onBack, onStart, languages, canSuggest }: Props & { languages: string[]; canSuggest: boolean }) {
  const { notes, auto, problem, sources } = useMeeting()
  const [choice, setChoice] = useState(() => String(Math.max(0, listener.choices.findIndex((one) => String(one.sources) === String(sources)))))
  // Asked every time: the people in the next meeting are others.
  const [agreed, setAgreed] = useState(false)
  const place = useQuery({ queryKey: ['meeting-place'], queryFn: listener.look, staleTime: 0, refetchOnWindowFocus: 'always' })

  function start() {
    // Nothing may be awaited before this, or the browser no longer counts it as the user's click.
    void meeting.start(listener.choices[Number(choice)]!.sources)
    onStart()
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        {place.data?.name && <p className="text-lg leading-snug font-semibold">{place.data.name}</p>}
        {place.data?.title && <p className="truncate text-sm text-muted">{place.data.title}</p>}
        <p className="text-sm text-pretty text-muted">You read what is said, and get an answer suggested to a question. QuickAssist never speaks or writes in the meeting.</p>
      </div>
      {place.data?.hint && <Notice>{place.data.hint}</Notice>}
      <FormError message={problem ?? undefined} />
      <section className="space-y-2">
        <h2 className="text-sm font-medium">What to listen to</h2>
        <RadioCards
          label="What to listen to"
          value={choice}
          onValueChange={setChoice}
          options={listener.choices.map(({ label, description }, index) => ({ value: String(index), label, description: String(index) === choice ? description : undefined }))}
          className="sm:grid-flow-row"
        />
        <p className="text-sm text-muted">{describeLanguages(languages)}</p>
      </section>
      <Field label="About you and this meeting" optional hint="Suggestions use only this and what is said. Without it they cannot know your projects.">
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            maxLength={MAX_NOTES}
            value={notes}
            placeholder="I look after the payment service. Today we plan the next release."
            onChange={(event) => meeting.change({ notes: event.target.value })}
          />
        )}
      </Field>
      {canSuggest ? (
        <Checkbox className="items-start" checked={auto} onCheckedChange={(checked) => meeting.change({ auto: checked })}>
          <span>
            Suggest an answer to every question at once
            <span className="block text-xs text-muted">Each one is a request to the AI provider. Otherwise you press a button.</span>
          </span>
        </Checkbox>
      ) : (
        <Notice tone="warning">No model for questions is set up on your server, so you will get the text but no suggestions.</Notice>
      )}
      <section aria-label="Before you start" className="space-y-3 border-t pt-4">
        <h2 className="text-xl font-semibold">Do the others know?</h2>
        <p className="text-sm text-pretty text-muted">
          Tell everyone before you start. In many places the law or an employer asks for their agreement before a talk is transcribed, even when nothing is
          kept. Do not use this in an exam, or in an interview that does not allow help.
        </p>
        <p className="text-sm text-pretty text-muted">
          The sound goes to your server, {new URL(getBackendUrl()).host}, which turns it into text and keeps neither. When a suggestion is asked for, the question,
          the talk before it and your note go to the AI provider.
        </p>
        <Checkbox checked={agreed} onCheckedChange={setAgreed}>
          Everyone I will hear knows and agrees
        </Checkbox>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button variant="primary" disabled={!agreed} onClick={start}>
            Start listening
          </Button>
          {onBack && (
            <Button variant="ghost" onClick={onBack}>
              Back to what was said
            </Button>
          )}
        </div>
        <p className="text-sm text-muted">A bar with Pause and Stop stays at the top for as long as it listens. {listener.endsWith}</p>
      </section>
    </div>
  )
}

function describeLanguages(languages: string[]) {
  if (languages.length === 1) return `Your server understands ${languages[0]}.`
  return `Your server recognizes the language itself: ${new Intl.ListFormat('en').format(languages)}.`
}
