import { memo, useEffect, useState } from 'react'
import { ArrowDown, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { CopyButton } from '../conversation/copy-button'
import { useFollow } from '../conversation/use-follow'
import { clock } from '../listening-bar'
import { meeting, useMeeting, type Line } from './store'

const NAMES = { MICROPHONE: 'You', MEETING: 'Others' } as const

export function Transcript({ onAgain }: { onAgain: () => void }) {
  const { status, lines, questions, current, sources, leftOut } = useMeeting()
  const { box, content, away, toEnd } = useFollow(undefined, lines[0]?.key)
  // One source hears everybody, so it says nothing about who speaks.
  const named = sources.length > 1
  // Once there is a suggestion, the question no longer waits.
  const waiting = new Set(questions.filter(({ suggestion }) => !suggestion).map(({ line }) => line))
  const open = questions.find(({ key }) => key === current)?.line
  const text = () => lines.map(({ start, source, text: said }) => `${clock(start)} ${named ? `${NAMES[source]}: ` : ''}${said}`).join('\n')

  return (
    <section aria-label="What was said" className="relative flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-10 shrink-0 items-center gap-1 pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-muted">What was said</h2>
        {status === 'off' && (
          <Button size="sm" onClick={onAgain}>
            Listen again
          </Button>
        )}
        {lines.length > 0 && (
          <>
            <CopyButton label="Copy what was said" text={text} />
            <Button variant="ghost" size="icon" className="size-8" aria-label="Clear the meeting" title="Clear the meeting" onClick={clear}>
              <Trash2 aria-hidden />
            </Button>
          </>
        )}
      </header>
      <div ref={box} tabIndex={0} role="log" aria-live="off" aria-label="Transcript" className="min-h-0 flex-1 overflow-y-auto pb-4 pl-2 [scrollbar-gutter:stable] focus-visible:-outline-offset-2">
        <div ref={content}>
          {lines.length === 0 && <Nothing />}
          <ol>
            {lines.map((line, index) => (
              <Row key={line.key} line={line} name={named && lines[index - 1]?.source !== line.source ? NAMES[line.source] : null} waiting={waiting.has(line.key)} open={open === line.key} />
            ))}
          </ol>
          {leftOut >= 1 && <p className="px-2 pt-2 text-sm text-muted">Your server could not keep up. About {Math.round(leftOut)} seconds are missing.</p>}
        </div>
      </div>
      {away && (
        <Button size="sm" className="absolute right-4 bottom-3 shadow-float" onClick={toEnd}>
          <ArrowDown aria-hidden />
          Newest
        </Button>
      )}
    </section>
  )
}

function clear() {
  const undo = meeting.clear()
  toast('Meeting cleared', { duration: 8_000, action: { label: 'Undo', onClick: undo } })
}

/** The timer runs even when no sound arrives, so silence has to be said. */
const SILENT_MS = 20_000

function Nothing() {
  const { status, sources } = useMeeting()
  const [silent, setSilent] = useState(false)
  useEffect(() => {
    if (status !== 'listening') return
    const timer = setTimeout(() => setSilent(true), SILENT_MS)
    return () => {
      clearTimeout(timer)
      setSilent(false)
    }
  }, [status])
  const check = sources.includes('MEETING') ? 'Check that the meeting plays sound here and is not muted.' : 'Check that your microphone is on.'
  return (
    <p role="status" className="px-2 text-sm text-muted">
      {status === 'starting' && 'Connecting to your server.'}
      {status === 'paused' && 'Nothing is heard while this is paused.'}
      {status === 'interrupted' && 'The connection is being made again.'}
      {status === 'listening' && (silent ? <span className="text-ink">Nothing heard yet. {check}</span> : 'Words appear here as soon as somebody speaks.')}
      {status === 'off' && 'Nothing was said.'}
    </p>
  )
}

/** Any finished sentence can be answered. Questions carry the highlighter until they have a suggestion, as everything that waits for the user does. */
const Row = memo(function Row({ line, name, waiting, open }: { line: Line; name: string | null; waiting: boolean; open: boolean }) {
  const { text, start, isFinal } = line
  return (
    <li className={cn('text-sm', name && 'pt-2 first:pt-0')}>
      {name && <p className="px-2 text-xs font-semibold">{name}</p>}
      <button
        type="button"
        disabled={!isFinal}
        aria-pressed={open}
        title={isFinal ? 'Answer this' : undefined}
        onClick={() => meeting.choose(line)}
        className="grid w-full grid-cols-[3.25rem_minmax(0,1fr)] rounded-control px-2 py-1 text-left hover:bg-sunken focus-visible:-outline-offset-2 disabled:cursor-default disabled:hover:bg-transparent aria-pressed:bg-sunken pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        <span className="text-xs leading-5.5 text-muted tabular-nums">{clock(start)}</span>
        <span className={cn('wrap-anywhere', !isFinal && 'text-muted')}>{waiting ? <mark className="box-decoration-clone bg-signal px-0.5 text-signal-ink">{text}</mark> : text}</span>
      </button>
    </li>
  )
})
