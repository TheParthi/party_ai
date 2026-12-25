/** Choices about every answer. Settings has them, and the menu of the Windows application. */
import { useEffect, useId, useRef, useState } from 'react'
import { Select } from '@ui/select'
import { Input } from '@ui/input'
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

export function Wishes({ label = 'Additional instructions', labelClass, rows = 3 }: { label?: string; labelClass?: string; rows?: number }) {
  return <SavedText name="custom_instructions" label={label} labelClass={labelClass} max={MAX_WISHES} rows={rows} placeholder="For example: keep answers short, with one example" />
}

type SavedTextProps = {
  name: 'custom_instructions' | 'field' | 'background'
  label: string
  labelClass?: string
  max: number
  /** One row takes no line breaks. */
  rows: number
  placeholder: string
}

/** Saved after a pause in typing, and when the field is left. */
export function SavedText({ name, label, labelClass = 'text-sm font-medium', max, rows, placeholder }: SavedTextProps) {
  const saved = useCurrentUser().preferences[name]
  const { mutate } = usePreference()
  const id = useId()
  const [text, setText] = useState(saved)
  const latest = useRef({ text, saved })
  useEffect(() => {
    latest.current = { text, saved }
  })
  useEffect(() => {
    if (text.trim() === saved) return
    const timer = setTimeout(() => mutate({ [name]: text.trim() }), TYPING_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [name, text, saved, mutate])
  useEffect(
    () => () => {
      const { text: last, saved: before } = latest.current
      if (last.trim() !== before) mutate({ [name]: last.trim() })
    },
    [name, mutate],
  )
  const onChange = (event: { target: { value: string } }) => setText(event.target.value)
  const onBlur = () => {
    if (text.trim() !== saved) mutate({ [name]: text.trim() })
  }
  const control = { id, maxLength: max, value: text, placeholder, onChange, onBlur }
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        <span className="text-xs text-muted tabular-nums">
          {text.length}/{max}
        </span>
      </div>
      {rows === 1 ? <Input {...control} /> : <Textarea {...control} rows={rows} />}
    </div>
  )
}
