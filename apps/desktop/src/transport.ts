/**
 * Sends the assistant's requests through Rust, which adds the real access token. The window has no network access of
 * its own, so nothing in it can talk to another server.
 */
import { Channel, invoke } from '@tauri-apps/api/core'

type Head = { status: number; headers: Record<string, string> }
/** First the head, then pieces of the body, then null. */
type Message = Head | ArrayBuffer | null

const EMPTY = [204, 205, 304]
const isHead = (message: Message): message is Head => message !== null && 'status' in message

export function transport(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = headers.get('Authorization')?.replace(/^Bearer /, '') ?? null
  headers.delete('Authorization')
  const { signal } = init
  const id = crypto.randomUUID()

  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    let body!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>
    let over = false
    const abort = () => void invoke('http_abort', { id })
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({ start: (controller) => void (body = controller), cancel: () => end(abort) })
    const end = (last: () => void) => {
      if (over) return
      over = true
      signal?.removeEventListener('abort', stop)
      last()
    }
    const fail = (reason: unknown) =>
      end(() => {
        reject(reason)
        body.error(reason)
      })
    const stop = () => {
      abort()
      fail(signal?.reason)
    }
    signal?.addEventListener('abort', stop)

    const events = new Channel<Message>()
    events.onmessage = (message) => {
      if (over) return
      if (message === null) end(() => body.close())
      else if (isHead(message)) resolve(new Response(EMPTY.includes(message.status) ? null : stream, message))
      else body.enqueue(new Uint8Array(message))
    }
    const request = { id, method: init.method ?? 'GET', url, token, headers: Object.fromEntries(headers), body: init.body ?? null }
    invoke('http_request', { request, events }).catch((problem) => fail(new TypeError(String(problem))))
  })
}
