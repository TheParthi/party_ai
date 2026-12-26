import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { ErrorState } from '@ui/states'
import { LoadingNote, Skeleton } from '@ui/skeleton'
import { isAllowanceUsed, PlanOffers } from '../allowance'
import { canRegenerate, chat, useChat, type ChatState } from '../chat'
import { CONFIG, queryClient } from '../query'
import { openConversation, regenerate, retry } from '../workspace'
import { Message } from './message'
import { Opening } from './opening'
import { useFollow } from './use-follow'
import './markdown.css'

export function Conversation() {
  const state = useChat()
  const empty = state.messages.length === 0 && state.activity === 'idle' && !state.error
  return (
    <main className="relative min-h-0 flex-1 bg-sheet">
      {empty ? <Opening /> : <Thread state={state} />}
      <Announcer />
    </main>
  )
}

function Thread({ state }: { state: ChatState }) {
  const { messages, activity, hasOlder } = state
  const lastQuestion = messages.findLast((message) => message.author === 'USER')?.key
  const { box, content, away, toEnd, keepPlace } = useFollow(lastQuestion, messages[0]?.key)
  const older = useMutation({
    mutationFn: () => {
      keepPlace()
      return chat.loadOlder()
    },
    onError: (error) => toast.error(error.message),
  })

  return (
    <>
      <div ref={box} className="scroll-column relative h-full [overflow-anchor:none]">
        <div ref={content} className="scroll-content flex flex-col py-4">
          {activity === 'loading' && <Loading />}
          {hasOlder && (
            <Button size="sm" className="mb-4 self-center" pending={older.isPending} onClick={() => older.mutate()}>
              Show older messages
            </Button>
          )}
          <ol className="space-y-4">
            {messages.map((message, index) => (
              <Message
                key={message.key}
                message={message}
                last={index === messages.length - 1}
                question={index === messages.length - 1 ? messages[index - 1] : undefined}
                idle={activity === 'idle'}
                again={canRegenerate(messages)}
              />
            ))}
          </ol>
          <Problem state={state} />
        </div>
      </div>
      {away && (
        <Button size="sm" className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-float" onClick={toEnd}>
          <ArrowDown aria-hidden />
          Jump to latest
        </Button>
      )}
    </>
  )
}

function Loading() {
  return (
    <div className="space-y-3">
      <LoadingNote>Opening the conversation</LoadingNote>
      <Skeleton className="w-3/5" />
      <Skeleton />
      <Skeleton className="w-4/5" />
    </div>
  )
}

function Problem({ state: { error, messages, conversationId } }: { state: ChatState }) {
  // The administrator may have switched AI off meanwhile; the field below then says so.
  useEffect(() => {
    if (error?.code === 'ai_disabled') void queryClient.invalidateQueries({ queryKey: CONFIG })
  }, [error])
  const last = messages.at(-1)
  if (!error) return last?.status === 'FAILED' ? <p className="pt-2 text-sm text-muted">Stopped before an answer began.</p> : null
  const [title, again] = !last
    ? ['The conversation could not be opened', () => openConversation(conversationId!)]
    : last.status === 'FAILED'
      ? ['There is no answer yet', () => void retry()]
      : last.status === 'INCOMPLETE'
        ? ['The answer broke off', () => void regenerate()]
        : ['There is no new answer', () => void regenerate()]
  const goOn = again as () => void
  return (
    <>
      <ErrorState className="pt-4 pb-0" title={title as string} error={error} onRetry={goOn} />
      {isAllowanceUsed(error) && <PlanOffers onCovered={goOn} className="max-w-prose pt-4" />}
    </>
  )
}

/** Says that an answer has started and ended. The words themselves are not read out while they arrive. */
function Announcer() {
  const [text, setText] = useState('')
  useEffect(() => {
    let before = chat.get().activity
    return chat.subscribe(() => {
      const { activity, messages } = chat.get()
      if (activity === before) return
      if (activity === 'waiting') setText('Waiting for the answer')
      else if (activity === 'idle' && before === 'streaming') {
        setText(messages.at(-1)?.status === 'COMPLETE' ? 'The answer is complete' : 'The answer stopped before the end')
      }
      before = activity
    })
  }, [])
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  )
}
