/** Sends a question and reads the answer as it is written (Server-Sent Events). */
import type { Schema } from '@quickassist/shared-types'
import { platform } from '@platform'
import { ApiError, toApiError } from '@ui/lib/http'
import { authorizedFetch } from './client'
import { uploadWith, type Progress } from './upload'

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

export type StreamHandlers = {
  signal: AbortSignal
  onStart: (start: AnswerStart) => void
  onText: (text: string) => void
  /** Called with the share that has been sent, for requests large enough to wait for. */
  onUpload?: Progress
}

/** Characters. Anything smaller is sent before its progress could be seen. */
const LARGE = 200_000

/** Resolves when the answer is complete. Every failure is an `ApiError`, except an abort by the caller. */
export async function streamAnswer(path: string, body: unknown, handlers: StreamHandlers): Promise<AnswerDone> {
  const text = JSON.stringify(body)
  const init = { method: 'POST', signal: handlers.signal, headers: { 'Content-Type': 'application/json' }, body: text }
  const upload = !platform.transport && handlers.onUpload && text.length > LARGE ? uploadWith(handlers.onUpload) : undefined
  const response = await authorizedFetch(path, init, undefined, upload)
  if (!response.ok) throw await toApiError(response)
  const parse = createEventParser()
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (const event of parse(value)) {
        const finished = dispatch(event, handlers)
        if (finished) return finished
      }
    }
  } catch (error) {
    if (error instanceof ApiError || handlers.signal.aborted) throw error
  }
  throw new ApiError(0, 'interrupted', 'The connection broke before the answer was complete.')
}

export function dispatch({ name, data }: StreamEvent, handlers: Omit<StreamHandlers, 'signal'>): AnswerDone | null {
  if (name === 'start') handlers.onStart(data as AnswerStart)
  else if (name === 'delta') handlers.onText((data as Schema<'StreamDelta'>).text)
  else if (name === 'done') return data as AnswerDone
  else if (name === 'error') {
    const { code, message, request_id } = data as Schema<'StreamError'>
    throw new ApiError(502, code, message, { requestId: request_id })
  }
  return null
}
