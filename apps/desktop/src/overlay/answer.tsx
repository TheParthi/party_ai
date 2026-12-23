/** The card below the pill with the conversation and the field for a question. */
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, SquarePen, X } from 'lucide-react'
import { useChat } from '@/panel/chat'
import { Conversation } from '@/panel/conversation/conversation'
import { isBlank, titleOf } from '@/panel/header'
import { useMeeting } from '@/panel/meeting/store'
import { startNew } from '@/panel/workspace'
import { native } from '~/native'
import { step } from './actions'
import { Ask, hasCode } from './follow-up'
import { getBar, inBounds, openCard, resizeCard, useBar, type Card, type Size } from './store'
import { useDrag } from './use-fit'

export function Answer() {
  const chat = useChat()
  const { conversationId, activity } = chat
  const busy = activity !== 'idle'
  return (
    <SizedCard label="Answer" size={hasCode(chat.messages) ? 'code' : 'text'}>
      <CardHeader title={titleOf(chat)}>
        <button type="button" className="round" aria-label="Earlier answer" title="Earlier answer" disabled={busy} onClick={() => void step(-1)}>
          <ChevronLeft aria-hidden />
        </button>
        <button type="button" className="round" aria-label="Later answer" title="Later answer" disabled={busy || !conversationId} onClick={() => void step(1)}>
          <ChevronRight aria-hidden />
        </button>
        <button type="button" className="round" aria-label="New conversation" title="New conversation" disabled={isBlank(chat)} onClick={startNew}>
          <SquarePen aria-hidden />
        </button>
        <button
          type="button"
          className="round"
          aria-label="Open in the full window"
          title="Open in the full window"
          // It is stored once the answer is there.
          disabled={!conversationId || busy}
          onClick={() => (openCard(null), void native.expandPanel(conversationId))}
        >
          <Maximize2 aria-hidden />
        </button>
      </CardHeader>
      <Conversation />
      <Ask />
    </SizedCard>
  )
}

/** While it listens, both cards are one press apart. */
export function CardHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { status, lines } = useMeeting()
  const { card } = useBar()
  const both = status !== 'off' || lines.length > 0
  const place = (id: Card, label: string) => (
    <button type="button" className="tab" aria-current={card === id || undefined} onClick={() => openCard(id)}>
      {label}
    </button>
  )
  return (
    <header className="flex shrink-0 items-center gap-0.5 border-b py-2 pr-2.5 pl-3" {...useDrag()}>
      {both && (
        <nav aria-label="Cards" className="flex shrink-0 gap-0.5 pr-1">
          {place('listen', 'Conversation')}
          {place('answer', 'Answer')}
        </nav>
      )}
      <h1 className="min-w-0 flex-1 truncate px-1.5 text-sm font-medium text-muted" title={title}>
        {both ? <span className="sr-only">{title}</span> : title}
      </h1>
      {children}
      <button type="button" className="round" aria-label="Close" title="Close. Nothing is lost" onClick={() => openCard(null)}>
        <X aria-hidden />
      </button>
    </header>
  )
}

export function SizedCard({ label, size = 'text', children }: { label: string; size?: Size; children: ReactNode }) {
  const { width, height } = inBounds(useBar().sizes[size])
  return (
    <section aria-label={label} className="glass card relative" style={{ width, height }}>
      {children}
      <Grip size={size} />
    </section>
  )
}

const STEP = 40

function Grip({ size }: { size: Size }) {
  const from = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const keys: Record<string, [number, number]> = { ArrowRight: [STEP, 0], ArrowLeft: [-STEP, 0], ArrowDown: [0, STEP], ArrowUp: [0, -STEP] }
  return (
    <button
      type="button"
      data-grip
      className="grip"
      aria-label="Size of the card. Change it with the arrow keys"
      title="Drag to change the size"
      onKeyDown={(event: KeyboardEvent) => {
        const change = keys[event.key]
        if (!change) return
        event.preventDefault()
        const { width, height } = inBounds(getBar().sizes[size])
        resizeCard(size, { width: width + change[0], height: height + change[1] })
      }}
      onPointerDown={(event: PointerEvent<HTMLElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        from.current = { x: event.screenX, y: event.screenY, ...inBounds(getBar().sizes[size]) }
      }}
      onPointerMove={(event: PointerEvent) => {
        const start = from.current
        // The card grows to both sides of its middle, so the corner stays below the pointer.
        if (start) resizeCard(size, { width: start.width + 2 * (event.screenX - start.x), height: start.height + event.screenY - start.y })
      }}
      onPointerUp={() => {
        from.current = null
      }}
    >
      <svg aria-hidden width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
        <path d="M8 1 1 8M8 5.5 5.5 8" />
      </svg>
    </button>
  )
}
