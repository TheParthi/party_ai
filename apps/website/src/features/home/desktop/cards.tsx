/** What opens below the bar. */
import { Button } from '@quickassist/ui/button'
import { AnswerBox } from '@/components/answer-box'
import { useWriting, Written, type Block } from '../writing'
import { callAt, type CallState } from './call'
import type { Desktop } from './use-desktop'

const CAPTURED: Block[] = [
  { text: 'Quote B, at ₹2,625 a seat.' },
  { text: 'Quote C comes to ₹2,700 a seat and quote A to ₹3,000.' },
]

export function Card({ desktop }: { desktop: Desktop }) {
  const { mode, time } = desktop
  if (mode === 'captured') return <Captured onClose={desktop.close} />
  if (mode === 'asking') return <Consent onStart={desktop.start} onClose={desktop.close} />
  if (mode === 'listening' || mode === 'paused' || mode === 'heard') {
    return <Conversation call={callAt(time)} onClose={mode === 'heard' ? desktop.close : undefined} />
  }
  return null
}

function Captured({ onClose }: { onClose: () => void }) {
  const { count, done } = useWriting(CAPTURED, 'captured', { wait: 100 })
  return (
    <AnswerBox title="Answer" busy={!done} onClose={onClose} foot="Written in advance for this demo.">
      <div className="space-y-2 px-4 py-3.5 text-lg leading-snug">
        <Written blocks={CAPTURED} count={count} waiting="Thinking" />
      </div>
    </AnswerBox>
  )
}

/** The app asks this every time. */
function Consent({ onStart, onClose }: { onStart: () => void; onClose: () => void }) {
  return (
    <AnswerBox
      title="Conversation mode"
      onClose={onClose}
      foot="This demo has no sound. It does not use your microphone."
    >
      <div className="space-y-4 px-4 py-4 sm:px-5">
        <div className="space-y-1.5">
          <p className="text-xl font-semibold">Do the others know?</p>
          <p className="text-sm text-muted">
            Tell everyone before you start: many places ask for their agreement. Do not use this in an exam, or in an
            interview that does not allow help.
          </p>
        </div>
        <Button variant="primary" className="h-12 px-5" onClick={onStart}>
          They know. Start listening
        </Button>
      </div>
    </AnswerBox>
  )
}

function Conversation({ call, onClose }: { call: CallState; onClose?: () => void }) {
  const { lines, question } = call
  return (
    <AnswerBox title="Conversation" busy={question !== null && !question.done} onClose={onClose}>
      <div className="min-h-32 space-y-2 border-b px-4 py-3.5">
        {question ? (
          <>
            <p className="text-sm leading-normal">
              <span className="bg-selection box-decoration-clone px-1 py-0.5">{question.text}</span>
            </p>
            <p className="text-lg leading-snug font-medium">
              {question.answer || <span className="text-muted">Thinking</span>}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted">The answer to the newest question appears here.</p>
        )}
      </div>
      {/* Older lines fade out at the top. */}
      <div className="bg-under">
        <ol className="flex h-36 flex-col justify-end gap-1.5 overflow-hidden mask-t-from-75% px-4 py-3 text-sm">
          {lines.length === 0 && <li className="text-muted">Waiting for somebody to speak</li>}
          {lines.map(({ text, final }) => (
            <li key={text.split(' ', 1)[0]} className="grid grid-cols-[4rem_1fr]">
              <span className="text-muted">Others</span>
              <span className={final ? '' : 'text-muted'}>{text}</span>
            </li>
          ))}
        </ol>
      </div>
      <p role="status" className="sr-only">
        {question?.done && `Question: ${question.text} Answer: ${question.answer}`}
      </p>
    </AnswerBox>
  )
}
