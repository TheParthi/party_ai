/** The card for a conversation in the room or on the computer: first the question, then what is said and what to answer. */
import { useEffect, useId, useState } from 'react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { FormError } from '@ui/field'
import { Notice } from '@ui/states'
import { Textarea } from '@ui/textarea'
import { getBackendUrl } from '@/api/session'
import { PlansWhenUsedUp } from '@/panel/allowance'
import { MeetingSetup } from '@/panel/meeting/setup'
import { meeting, useMeeting } from '@/panel/meeting/store'
import { SuggestionPane } from '@/panel/meeting/suggestion'
import { Transcript } from '@/panel/meeting/transcript'
import { useConfig } from '@/panel/query'
import { SwitchRow } from '~/views/this-computer'
import { whenAskedToStart } from './actions'
import { CardHeader, SizedCard } from './answer'
import { CapsOf } from './caps'

export function Listen() {
  const { status, lines, questions, current } = useMeeting()
  const isProgram = questions.find(({ key }) => key === current)?.suggestion?.text.includes('```')
  const [again, setAgain] = useState(false)
  if (status === 'off' && (again || lines.length === 0)) return <Before onStart={() => setAgain(false)} onBack={lines.length ? () => setAgain(false) : undefined} />
  return (
    <SizedCard label="Conversation" size={isProgram ? 'code' : 'text'}>
      <CardHeader title="Conversation" />
      <Problem />
      <SuggestionPane wide={false} />
      <Transcript onAgain={() => setAgain(true)} />
    </SizedCard>
  )
}

function Problem() {
  const { problem, status } = useMeeting()
  if (!problem || status !== 'off') return null
  return (
    <div className="space-y-2 p-3">
      <FormError message={problem} />
      <PlansWhenUsedUp kind="AUDIO" />
    </div>
  )
}

const listener = platform.listener!
const NAMES = ['Others', 'Others and me', 'Only me']
const MAX_NOTES = 4_000

function Before({ onStart, onBack }: { onStart: () => void; onBack?: () => void }) {
  const config = useConfig()
  return (
    <section aria-label="Conversation" className="glass card w-[560px]">
      <CardHeader title="Conversation mode" />
      <div className="space-y-4 px-4 py-4">
        {config.data?.speech ? <Question canSuggest={config.data.ready.includes('GENERAL_TEXT')} onStart={onStart} onBack={onBack} /> : <MeetingSetup listener={listener} onStart={onStart} />}
      </div>
    </section>
  )
}

function Question({ canSuggest, onStart, onBack }: { canSuggest: boolean; onStart: () => void; onBack?: () => void }) {
  const { notes, sources, problem } = useMeeting()
  const [choice, setChoice] = useState(() => Math.max(0, listener.choices.findIndex((one) => String(one.sources) === String(sources))))
  const [auto, setAuto] = useState(canSuggest)
  const id = useId()

  function start() {
    meeting.change({ auto: auto && canSuggest })
    void meeting.start(listener.choices[choice]!.sources)
    onStart()
  }
  // Without dependencies: the shortcut must use what is chosen now.
  useEffect(() => whenAskedToStart(start))

  return (
    <>
      <FormError message={problem ?? undefined} />
      {problem && <PlansWhenUsedUp kind="AUDIO" />}
      <div className="space-y-1.5">
        <h2 className="text-lg leading-snug font-semibold">Do the others know?</h2>
        <p className="text-sm text-pretty text-muted">
          Tell everyone before you start: many places ask for their agreement. Do not use this in an exam, or in an interview that does not allow help.
        </p>
      </div>
      <fieldset className="space-y-1.5">
        <legend className="name float-left mb-1.5">Listen to</legend>
        <div className="segments clear-both">
          {listener.choices.map(({ label }, index) => (
            <label key={label} title={label}>
              <input type="radio" name="sources" className="sr-only" checked={choice === index} onChange={() => setChoice(index)} />
              {NAMES[index]}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted">{listener.choices[choice]!.description}</p>
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor={id} className="name">
          About you
        </label>
        <Textarea id={id} rows={2} maxLength={MAX_NOTES} value={notes} placeholder="I look after the payment service. Suggestions use this." onChange={(event) => meeting.change({ notes: event.target.value })} />
      </div>
      {canSuggest ? (
        <SwitchRow title="Suggest an answer to every question" checked={auto} onChange={setAuto}>
          Each one is a request to the AI provider. When this is off, you press a button.
        </SwitchRow>
      ) : (
        <Notice tone="warning">No model for questions is set up on your server. You get the text, but no suggestions.</Notice>
      )}
      <div className="flex items-center gap-2">
        <Button variant="primary" className="pr-3" onClick={start}>
          They know. Start listening
          <CapsOf action="listen" />
        </Button>
        {onBack && (
          <Button variant="ghost" onClick={onBack}>
            Back to what was said
          </Button>
        )}
      </div>
      <p className="text-xs text-pretty text-muted">
        The sound goes to your server, {new URL(getBackendUrl()).host}, which turns it into text and keeps neither. Party only shows you words. It never speaks.
      </p>
    </>
  )
}
