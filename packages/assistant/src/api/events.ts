/** The answer as it is written, in Server-Sent Events. Knows nothing about sessions, so that a service worker can use it. */
import type { Schema } from '@quickassist/shared-types'
import { ApiError } from '@ui/lib/http'

export type AnswerStart = Schema<'StreamStart'>
export type AnswerDone = Schema<'StreamDone'>

type StreamEvent = { name: string; data: unknown }

/** Collects pieces of text and returns the events that are complete. */
export function createEventParser() {
  let buffer = ''
  return (piece: string): StreamEvent[] => {
    buffer += piece
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''
    return blocks.flatMap((block) => {
      const name = block.match(/^event: (.*)$/m)?.[1]
      const data = block.match(/^data: (.*)$/m)?.[1]
      return name && data ? [{ name, data: JSON.parse(data) as unknown }] : []
    })
  }
}

export type AnswerHandlers = {
  onStart: (start: AnswerStart) => void
  onText: (text: string) => void
}

export function dispatch({ name, data }: StreamEvent, handlers: AnswerHandlers): AnswerDone | null {
  if (name === 'start') handlers.onStart(data as AnswerStart)
  else if (name === 'delta') handlers.onText((data as Schema<'StreamDelta'>).text)
  else if (name === 'done') return data as AnswerDone
  else if (name === 'error') {
    const { code, message, request_id } = data as Schema<'StreamError'>
    throw new ApiError(502, code, message, { requestId: request_id })
  }
  return null
}
