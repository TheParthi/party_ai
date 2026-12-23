/** Sends a question and reads the answer as it is written (Server-Sent Events). */
import { platform } from '@platform'
import { ApiError, toApiError } from '@ui/lib/http'
import { authorizedFetch } from './client'
import { createEventParser, dispatch, type AnswerDone, type AnswerHandlers } from './events'
import { uploadWith, type Progress } from './upload'

export type StreamHandlers = AnswerHandlers & {
  signal: AbortSignal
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
