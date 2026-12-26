/** The pill: what Party is doing, and the one or two things to do next. */
import { useEffect, useState, type ReactNode } from 'react'
import { MessageSquareText, Pause, Play } from 'lucide-react'
import { useChat, chat } from '@/panel/chat'
import { isBlank } from '@/panel/header'
import { clock } from '@/panel/listening-bar'
import { meeting, useMeeting } from '@/panel/meeting/store'
import { stopChoosing, useWorkspace } from '@/panel/workspace'
import { checkConnection, useConnection } from '~/connection'
import type { Action } from '~/native'
import { capture, listen, pause, send } from './actions'
import { CapsOf } from './caps'
import { Left } from './left'
import { openCard, openTab, useBar } from './store'
import { useDrag } from './use-fit'

type Light = 'rest' | 'busy' | 'ready' | 'live' | 'problem'

export function Chip({ action, icon, children, ...button }: { action?: Action; icon?: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; 'aria-label'?: string }) {
  return (
    <button type="button" className="chip" {...button}>
      {action && <CapsOf action={action} />}
      {icon}
      {children}
    </button>
  )
}

export function Pill() {
  const { activity } = useChat()
  const { pictures, choosing, preparing } = useWorkspace()
  const { status } = useMeeting()
  const { tucked } = useBar()
  const connection = useConnection()
  const waiting = pictures.filter(({ isSent }) => !isSent)
  const picture = waiting.at(-1)

  if (choosing !== null) {
    return (
      <Frame light="busy" words="Choose an area">
        <Chip onClick={stopChoosing}>Cancel</Chip>
      </Frame>
    )
  }
  if (status !== 'off') return <Listening tucked={tucked} count={waiting.length} />
  if (activity === 'waiting' || activity === 'streaming') {
    return (
      <Frame light="busy" words={activity === 'waiting' ? 'Thinking' : 'Answering'}>
        <Chip action="cancel" onClick={chat.stop}>
          Stop
        </Chip>
      </Frame>
    )
  }
  if (connection === 'offline') {
    return (
      <Frame light="problem" words="Your server does not answer" bare>
        <Chip onClick={() => void checkConnection()}>Try again</Chip>
      </Frame>
    )
  }
  if (preparing) return <Frame light="busy" words="Preparing the picture" />
  if (picture) {
    return (
      <Frame light="ready" words={waiting.length === 1 ? 'Picture ready' : `${waiting.length} pictures ready`} extra={<img src={picture.dataUrl} alt="" className="thumb" draggable={false} />}>
        <Chip action="send" onClick={send}>
          Send
        </Chip>
        <Chip action="capture" onClick={capture}>
          Add
        </Chip>
      </Frame>
    )
  }
  return (
    <Frame light="rest" words="Waiting for input">
      <Chip action="capture" onClick={capture}>
        Capture
      </Chip>
      <Chip action="listen" onClick={listen}>
        Listen
      </Chip>
      <LastAnswer />
    </Frame>
  )
}

function LastAnswer() {
  const chat = useChat()
  const { card } = useBar()
  if (isBlank(chat) || card === 'answer') return null
  return (
    <Chip action="result" icon={<MessageSquareText aria-hidden />} onClick={() => openCard('answer')}>
      Answer
    </Chip>
  )
}

function Listening({ tucked, count }: { tucked: boolean; count: number }) {
  const { status, startedAt, lines } = useMeeting()
  const paused = status === 'paused'
  const words = { starting: 'Starting to listen', listening: 'Listening', interrupted: 'Reconnecting', paused: 'Paused', off: '' }[status]
  return (
    <Frame
      light={status === 'listening' ? 'live' : paused ? 'rest' : 'busy'}
      words={words}
      time={status === 'listening' || status === 'interrupted' ? startedAt : undefined}
      onOpen={() => openCard('listen')}
      hint="Show what was said"
      bare={tucked}
    >
      <Chip action="listen" onClick={meeting.stop} aria-label="Stop listening">
        Stop
      </Chip>
      {!tucked && (
        <>
          <Chip action="pause" icon={paused ? <Play aria-hidden /> : <Pause aria-hidden />} disabled={status === 'starting'} onClick={pause}>
            {paused ? 'Go on' : 'Pause'}
          </Chip>
          {count > 0 ? (
            <Chip action="send" onClick={send}>
              {count === 1 ? 'Send picture' : `Send ${count} pictures`}
            </Chip>
          ) : (
            <>
              {lines.length > 0 && (
                <Chip action="send" onClick={send}>
                  Answer
                </Chip>
              )}
              <Chip action="capture" onClick={capture}>
                Capture
              </Chip>
            </>
          )}
        </>
      )}
    </Frame>
  )
}

type FrameProps = {
  light: Light
  words: string
  /** Since when, in milliseconds. */
  time?: number
  extra?: ReactNode
  /** Without it, the words open the menu. */
  onOpen?: () => void
  hint?: string
  /** Without what is left of the plan. */
  bare?: boolean
  children?: ReactNode
}

function Frame({ light, words, time, extra, onOpen = () => openTab('home'), hint = 'Open the menu', bare, children }: FrameProps) {
  return (
    <div role="group" aria-label="Party" className="glass pill" {...useDrag()}>
      <button type="button" className="state" title={hint} onClick={onOpen}>
        <span aria-hidden className="light" data-is={light} />
        {extra}
        <span className="lines">
          <span>
            <span role="status">{words}</span>
            {time !== undefined && <Elapsed since={time} />}
          </span>{' '}
          {!bare && <Left />}
        </span>
        <span className="sr-only">. {hint}</span>
      </button>
      {children}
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
    <span aria-hidden className="pl-2.5 font-normal tabular-nums">
      {clock((now - since) / 1000)}
    </span>
  )
}
