/** Below an answer the room belongs to the answer: one line for the next question. Everything else is one press away. */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUp, Plus, Square } from 'lucide-react'
import { formatNumber } from '@ui/lib/format'
import { chat, useChat, type ChatMessage } from '@/panel/chat'
import { aboutCode, aboutPictures, aboutText } from '@/panel/compose'
import { ComposerDock } from '@/panel/composer/dock'
import { isBlank } from '@/panel/header'
import { useConfig } from '@/panel/query'
import { getWorkspace, submit, update, useWorkspace } from '@/panel/workspace'

/** It stays true for the whole conversation, so that the card does not jump between two answers. */
export const hasCode = (messages: ChatMessage[]) =>
  messages.some(({ author, content, details }) => (author === 'ASSISTANT' ? content.includes('```') : details?.action === 'SOLVE' || details?.action === 'DEBUG'))

export function Ask() {
  const state = useChat()
  const { notice, excerpt, code, errorText, scan, pictures, preparing, choosing } = useWorkspace()
  /** How many messages there were when the whole field was opened. The next question closes it again. */
  const [openedAt, setOpenedAt] = useState(-1)
  const count = state.messages.length
  // Something waits to be sent, or has to be said: that needs the whole field.
  const waits = notice || excerpt || code || errorText || scan || preparing || choosing !== null || pictures.some(({ isSent }) => !isSent)
  // What is left of the plan is in the pill already.
  if (openedAt === count || waits || isBlank(state)) return <ComposerDock usage={false} />
  return <FollowUp onAll={() => (update({ focusQuestion: true }), setOpenedAt(count))} />
}

/** The question goes to the model that gave the answer, with the picture if the answer was about one. */
function build(text: string, messages: ChatMessage[]) {
  const last = messages.findLast(({ author }) => author === 'USER')
  const { pictures } = getWorkspace()
  if (last?.images.length && pictures.length) return aboutPictures(null, pictures, text)
  return hasCode(messages) ? aboutCode('ASK', { code: null, errorText: '', text }) : aboutText('ASK', null, text)
}

function FollowUp({ onAll }: { onAll: () => void }) {
  const { activity, messages } = useChat()
  const { draft, focusQuestion } = useWorkspace()
  const limit = useConfig().data?.max_message_chars ?? Infinity
  const field = useRef<HTMLTextAreaElement>(null)
  const text = draft.trim()
  const over = text.length - limit
  const busy = activity === 'waiting' || activity === 'streaming'
  const canSend = activity === 'idle' && text !== '' && over <= 0
  const send = () => canSend && void submit(build(text, messages))

  useEffect(() => {
    if (!focusQuestion) return
    field.current?.focus()
    update({ focusQuestion: false })
  }, [focusQuestion])

  return (
    <section aria-label="Ask" className="shrink-0">
      <div className="follow-up">
        <button type="button" className="round" aria-label="More ways to ask" title="More ways to ask: text, a picture, code" onClick={onAll}>
          <Plus aria-hidden />
        </button>
        <textarea
          ref={field}
          rows={1}
          value={draft}
          aria-label="Follow-up question"
          placeholder="Ask a follow-up"
          aria-invalid={over > 0 || undefined}
          onChange={(event) => update({ draft: event.target.value })}
          onKeyDown={(event: KeyboardEvent) => {
            // While an input method is open, Enter accepts its suggestion.
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            send()
          }}
        />
        {busy ? (
          <button type="button" className="round" aria-label="Stop" title="Stop" onClick={() => (chat.stop(), field.current?.focus())}>
            <Square aria-hidden className="fill-current" />
          </button>
        ) : (
          <button type="button" className="round" aria-label="Send" title="Send" disabled={!canSend} onClick={send}>
            <ArrowUp aria-hidden />
          </button>
        )}
      </div>
      {over > 0 && (
        <p role="alert" className="px-1 pt-1.5 text-xs text-danger">
          This is {formatNumber(over)} characters too long to send.
        </p>
      )}
    </section>
  )
}
