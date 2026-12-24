import { useEffect, useState } from 'react'
import { Captions, CircleAlert, Pause, Play, Square, X } from 'lucide-react'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { PlansWhenUsedUp } from './allowance'
import { meeting, useMeeting, type MeetingState } from './meeting/store'
import { update, useWorkspace } from './workspace'

const two = (value: number) => String(value).padStart(2, '0')
/** 75 as 1:15, and 3,675 as 1:01:15. */
export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  const [hours, minutes] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60]
  return hours ? `${hours}:${two(minutes)}:${two(whole % 60)}` : `${minutes}:${two(whole % 60)}`
}

const WORDS: Record<Exclude<MeetingState['status'], 'off'>, string> = {
  starting: 'Starting to listen',
  listening: 'Listening',
  paused: 'Paused',
  interrupted: 'Reconnecting',
}
// Below 360 pixels the words matter more than their pictures.
const narrow = 'max-[359px]:[&_svg]:hidden'
const onInk = 'text-sheet hover:bg-sheet/15 active:bg-sheet/25 focus-visible:outline-sheet disabled:text-sheet/60'

/** Above every view for as long as Party listens, so that it can never be forgotten. */
export function ListeningBar() {
  const { status, startedAt, problem, lines } = useMeeting()
  const { view } = useWorkspace()
  // The form for starting shows the problem itself.
  if (status === 'off') return problem && (view !== 'meeting' || lines.length > 0) ? <Ended problem={problem} /> : null
  const paused = status === 'paused'
  // Solid only while it hears something.
  const colours = paused ? '' : onInk
  return (
    <div role="region" aria-label="Listening" className={cn('flex min-h-11 shrink-0 items-center gap-1 px-1.5 text-sm', paused ? 'border-b bg-sunken' : 'bg-ink text-sheet')}>
      <Button size="sm" variant="ghost" className={`min-w-0 flex-1 justify-start px-2 ${colours}`} onClick={() => update({ view: 'meeting' })} title="Show the meeting">
        <Captions aria-hidden className={status === 'listening' ? 'text-signal dark:text-signal-ink' : undefined} />
        <span role="status" className="truncate">
          {WORDS[status]}
        </span>
        {status !== 'starting' && !paused && <Elapsed since={startedAt} />}
      </Button>
      <Button size="sm" variant="ghost" className={`${colours} ${narrow}`} disabled={status === 'starting'} onClick={paused ? meeting.resume : meeting.pause}>
        {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
        {paused ? 'Go on' : 'Pause'}
      </Button>
      <Button size="sm" variant="ghost" className={`${colours} ${narrow}`} aria-label="Stop listening" onClick={meeting.stop}>
        <Square aria-hidden className="fill-current" />
        Stop
      </Button>
    </div>
  )
}

function Ended({ problem }: { problem: string }) {
  return (
    <div role="alert" className="flex shrink-0 items-start gap-2 border-b bg-sunken py-1 pr-1.5 pl-3.5 text-sm">
      <CircleAlert aria-hidden className="mt-2.5 size-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1 py-1.5">
        <p>{problem}</p>
        <PlansWhenUsedUp kind="AUDIO" className="mt-2" />
      </div>
      <Button size="icon" variant="ghost" aria-label="Close this message" title="Close this message" onClick={meeting.dismiss}>
        <X aria-hidden />
      </Button>
    </div>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span aria-hidden className="font-normal tabular-nums">
      {clock((now - since) / 1000)}
    </span>
  )
}
