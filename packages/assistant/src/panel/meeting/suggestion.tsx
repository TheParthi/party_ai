import { lazy, Suspense } from 'react'
import { ChevronLeft, ChevronRight, RotateCw, Square, TriangleAlert } from 'lucide-react'
import { Button } from '@ui/button'
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@ui/dropdown-menu'
import { cn } from '@ui/lib/utils'
import { PlansWhenUsedUp } from '../allowance'
import { Choice } from '../conversation/answer-form'
import { CopyButton } from '../conversation/copy-button'
import { useConfig } from '../query'
import { meeting, useMeeting, type Category, type Length, type Question, type Suggestion } from './store'

const Markdown = lazy(() => import('../conversation/markdown'))

const CATEGORIES: Record<Category, string> = {
  TECHNICAL: 'Technical question',
  CODING: 'Coding question',
  PROJECT: 'About your work',
  FOLLOW_UP: 'Follow-up question',
  CLARIFICATION: 'Asks you to clarify',
  GENERAL: 'Question',
}
const LENGTHS: { value: Length; label: string }[] = [
  { value: 'CONCISE', label: 'Short' },
  { value: 'BALANCED', label: 'Balanced' },
  { value: 'DETAILED', label: 'Detailed' },
]

/** The question that waits for the user, and what they could say. */
export function SuggestionPane({ wide }: { wide: boolean }) {
  const { questions, current } = useMeeting()
  const at = questions.findIndex(({ key }) => key === current)
  const question = questions[at]
  const newest = questions.at(-1)
  const unseen = questions.filter(({ seen }) => !seen)
  // With a suggestion the height is fixed, so that the transcript does not move while it is written.
  const height = question?.suggestion ? 'h-[58%]' : 'max-h-[58%]'
  return (
    <section aria-label="Question" className={cn('flex min-h-0 flex-col', wide ? 'border-l' : `shrink-0 border-b ${height}`)}>
      <p role="status" className="sr-only">
        {newest && `Question heard: ${newest.text}`}
      </p>
      {question ? (
        <>
          <header className="flex min-h-10 shrink-0 items-center gap-1 pr-2 pl-4 text-sm text-muted">
            <h2 className="min-w-0 flex-1 truncate font-medium">{CATEGORIES[question.category]}</h2>
            {unseen.length > 0 && (
              <Button size="sm" variant="primary" onClick={() => meeting.show(unseen[0]!.key)}>
                {unseen.length === 1 ? 'New question' : `${unseen.length} new`}
              </Button>
            )}
            {questions.length > 1 && (
              <>
                <Step label="Earlier question" to={questions[at - 1]} icon={ChevronLeft} />
                <span className="text-xs tabular-nums">
                  {at + 1} of {questions.length}
                </span>
                <Step label="Later question" to={questions[at + 1]} icon={ChevronRight} />
              </>
            )}
          </header>
          {/* A new question starts at its beginning. */}
          <div key={question.key} tabIndex={0} role="group" aria-label="Suggestion" className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1.5 pb-4 pl-4 [scrollbar-gutter:stable] focus-visible:-outline-offset-2">
            {/* Before the suggestion the question matters most, afterwards the words to say. */}
            <p className={cn('wrap-anywhere', question.suggestion ? 'line-clamp-3 text-sm font-medium' : 'text-lg leading-snug font-semibold')}>{question.text}</p>
            {question.suggestion ? <Words {...question.suggestion} /> : <Ask id={question.key} />}
          </div>
          {question.suggestion && <Controls id={question.key} {...question.suggestion} />}
        </>
      ) : (
        <div className="space-y-1 px-4 py-4 text-sm">
          <p className="font-medium">No question yet</p>
          <p className="text-muted">Questions the others ask appear here. You can also press any sentence to have it answered.</p>
        </div>
      )}
    </section>
  )
}

function Step({ label, to, icon: Icon }: { label: string; to: Question | undefined; icon: typeof ChevronLeft }) {
  return (
    <Button variant="ghost" size="icon" className="size-8" aria-label={label} title={label} disabled={!to} onClick={() => to && meeting.show(to.key)}>
      <Icon aria-hidden />
    </Button>
  )
}

function Ask({ id }: { id: string }) {
  const canSuggest = useConfig().data?.ready.includes('GENERAL_TEXT') ?? true
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" variant="primary" disabled={!canSuggest} onClick={() => void meeting.suggest(id)}>
        Suggest an answer
      </Button>
      <LengthChoice />
      {!canSuggest && <p className="w-full text-sm text-muted">No model for questions is set up on your server.</p>}
    </div>
  )
}

const isBusy = ({ status }: Suggestion) => status === 'waiting' || status === 'writing'

function Words(suggestion: Suggestion) {
  const { text, status, problem } = suggestion
  return (
    <div className="to-say space-y-2">
      <span className="sr-only">You could say:</span>
      {text && (
        <Suspense fallback={<div className="text-base whitespace-pre-wrap wrap-anywhere">{text}</div>}>
          <Markdown text={text} live={status === 'writing'} />
        </Suspense>
      )}
      {status === 'waiting' && !text && (
        <p className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden className="writing" />
          Waiting for the suggestion
        </p>
      )}
      {(status === 'stopped' || problem) && (
        <p role={problem ? 'alert' : undefined} className="flex items-start gap-1.5 text-sm">
          <TriangleAlert aria-hidden className="mt-0.75 size-4 shrink-0 text-warning" />
          {problem ?? 'Stopped before the end'}
        </p>
      )}
      {problem && <PlansWhenUsedUp kind="TEXT" />}
    </div>
  )
}

/** Below the text and not in it, so that they stay in reach however long it gets. */
function Controls({ id, ...suggestion }: Suggestion & { id: string }) {
  const { text, status, model } = suggestion
  return (
    <footer className="flex shrink-0 items-center gap-x-1 px-4 py-1 text-xs text-muted">
      <LengthChoice again={() => void meeting.suggest(id)} />
      <p className="min-w-0 flex-1 truncate">
        {status === 'complete' && 'Check it before you say it.'}
        {status === 'waiting' && text && 'Writing another one'}
      </p>
      {isBusy(suggestion) ? (
        <Button size="sm" onClick={meeting.stopWriting}>
          <Square aria-hidden className="fill-current" />
          Stop writing
        </Button>
      ) : (
        <div className="-mr-2 flex">
          {text && <CopyButton label="Copy the suggestion" text={() => text} />}
          <Button size="icon" variant="ghost" className="size-8" aria-label="Suggest another answer" title={`Suggest another answer${model ? ` (${model})` : ''}`} onClick={() => void meeting.suggest(id)}>
            <RotateCw aria-hidden />
          </Button>
        </div>
      )}
    </footer>
  )
}

/** Beside a suggestion, another length is asked for at once. */
function LengthChoice({ again }: { again?: () => void }) {
  const { length } = useMeeting()
  return (
    <div className="-ml-1.5">
      <Choice name="Length" shown={LENGTHS.find(({ value }) => value === length)!.label} idle>
        <DropdownMenuRadioGroup
          value={length}
          onValueChange={(value) => {
            meeting.change({ length: value as Length })
            again?.()
          }}
        >
          {LENGTHS.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </Choice>
    </div>
  )
}
