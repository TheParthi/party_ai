import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { Button } from '@ui/button'
import { formatNumber } from '@ui/lib/format'
import { cn } from '@ui/lib/utils'
import { chat, useChat, type Outgoing } from '../chat'
import { isBlank } from '../header'
import { submit, update, useWorkspace } from '../workspace'

type ComposerProps = {
  label: string
  placeholder: string
  limit: number
  /** Turns the typed text into a request. */
  build: (text: string) => Outgoing
  /** What the question is about, or a way to choose it. */
  above?: ReactNode
  /** Actions left of the Send button. */
  tools?: ReactNode
  /** For modes that need something besides words. True allows sending without any, false prevents sending. */
  attached?: boolean
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
}

/** The counter appears when this much, or less, is left. */
const NEARLY_FULL = 500

/** The question field shared by all modes. The text stays when the mode changes. */
export function Composer({ label, placeholder, limit, build, above, tools, attached, onPaste }: ComposerProps) {
  const { draft, focusQuestion } = useWorkspace()
  const state = useChat()
  const { activity } = state
  const field = useRef<HTMLTextAreaElement>(null)
  const busy = activity === 'waiting' || activity === 'streaming'
  const outgoing = build(draft.trim())
  const left = limit - draft.trim().length
  const canSend = activity === 'idle' && (attached ?? draft.trim() !== '') && left >= 0

  useEffect(() => {
    if (!focusQuestion) return
    field.current?.focus()
    update({ focusQuestion: false })
  }, [focusQuestion])

  function keyDown(event: KeyboardEvent) {
    // While an input method is open, Enter accepts its suggestion. Safari and some methods report only code 229.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (canSend) void submit(outgoing)
  }

  return (
    // Only what is attached scrolls, so the field and Send stay in sight. The height leaves out the padding of the dock.
    <div className={cn('flex max-h-[calc(60dvh-1rem)] flex-col gap-2', isBlank(state) && 'first-question')}>
      {/* The padding keeps focus rings from being cut off. */}
      <div className="-m-1 min-h-0 space-y-2 overflow-y-auto p-1 empty:hidden">{above}</div>
      <div className="flex shrink-0 grow flex-col rounded-control border border-control bg-sheet has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-ink">
        <textarea
          ref={field}
          rows={2}
          value={draft}
          aria-label={label}
          aria-describedby="question-room"
          placeholder={placeholder}
          onChange={(event) => update({ draft: event.target.value })}
          onKeyDown={keyDown}
          onPaste={onPaste}
          className="block field-sizing-content max-h-[35dvh] min-h-14 w-full grow resize-none bg-transparent px-3 pt-2 text-sm outline-none placeholder:text-muted"
        />
        <div className="flex items-end gap-1 p-1.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center">{tools}</div>
          {busy ? (
            <Button
              size="sm"
              onClick={() => {
                chat.stop()
                field.current?.focus()
              }}
            >
              <Square aria-hidden className="fill-current" />
              Stop
            </Button>
          ) : (
            <Button size="sm" variant="primary" disabled={!canSend} onClick={() => void submit(outgoing)}>
              <ArrowUp aria-hidden />
              Send
            </Button>
          )}
        </div>
      </div>
      <p id="question-room" className={cn('text-xs', left < 0 ? 'text-danger' : 'text-muted', left > NEARLY_FULL && 'hidden')}>
        {left < 0 ? `This is ${formatNumber(-left)} characters too long to send.` : `${formatNumber(left)} characters left`}
      </p>
    </div>
  )
}
