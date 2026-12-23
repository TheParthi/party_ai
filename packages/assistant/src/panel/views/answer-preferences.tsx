/** Choices about every answer. Settings has them, and the menu of the Windows application. */
import { useEffect, useId, useRef, useState } from 'react'
import { Select } from '@ui/select'
import { Textarea } from '@ui/textarea'
import type { FieldControlProps } from '@ui/field'
import { useCurrentUser } from '@/api/session'
import { KINDS, type QuestionKind } from '@/shared/kinds'
import { LANGUAGES } from '@/shared/preferences'
import { usePreference } from '../preference'

type Control = Partial<FieldControlProps> & { className?: string; 'aria-label'?: string }

export function AnswerLanguage(control: Control) {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  return (
    <Select
      {...control}
      value={preferences.answer_language ?? ''}
      onValueChange={(name) => change.mutate({ answer_language: name || null })}
      options={LANGUAGES.map((name) => ({ value: name, label: name }))}
      emptyLabel="Automatic"
    />
  )
}

/** The kinds a person captures. Summaries and translations have buttons of their own. */
const EXPECTED: QuestionKind[] = ['PROGRAMMING', 'SQL', 'DEBUGGING', 'MATH', 'LOGIC', 'FACT', 'ONE_MARK', 'TWO_MARK', 'FIVE_MARK', 'TEN_MARK']

export function Expected(control: Control) {
  const { preferences } = useCurrentUser()
  const change = usePreference()
  return (
    <Select
      {...control}
      value={preferences.question_type ?? ''}
      onValueChange={(kind) => change.mutate({ question_type: kind || null })}
      options={EXPECTED.map((kind) => ({ value: kind, label: kind === 'PROGRAMMING' ? 'Programming' : KINDS[kind].label }))}
      emptyLabel="Automatic"
    />
  )
}

const MAX_WISHES = 1_500
const TYPING_PAUSE_MS = 900

/** Saved after a pause in typing, and when the field is left. */
export function Wishes({ label = 'Additional instructions', labelClass = 'text-sm font-medium', rows = 3 }: { label?: string; labelClass?: string; rows?: number }) {
  const saved = useCurrentUser().preferences.custom_instructions
  const { mutate } = usePreference()
  const id = useId()
  const [text, setText] = useState(saved)
  const latest = useRef({ text, saved })
  useEffect(() => {
    latest.current = { text, saved }
  })
  useEffect(() => {
    if (text.trim() === saved) return
    const timer = setTimeout(() => mutate({ custom_instructions: text.trim() }), TYPING_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [text, saved, mutate])
  useEffect(
    () => () => {
      const { text: last, saved: before } = latest.current
      if (last.trim() !== before) mutate({ custom_instructions: last.trim() })
    },
    [mutate],
  )
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        <span className="text-xs text-muted tabular-nums">
          {text.length}/{MAX_WISHES}
        </span>
      </div>
      <Textarea id={id} rows={rows} maxLength={MAX_WISHES} value={text} placeholder="Add custom instructions for the model" onChange={(event) => setText(event.target.value)} />
    </div>
  )
}
