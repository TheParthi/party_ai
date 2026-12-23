/**
 * Sends a large request and reports how much of it has left. `fetch` cannot do that, so this uses XMLHttpRequest and
 * gives back the same `Response`, whose body can be read while it arrives.
 */
import { ApiError } from '@ui/lib/http'

export type Progress = (share: number) => void

export function uploadWith(onProgress: Progress) {
  return (url: string, init: RequestInit): Promise<Response> =>
    new Promise((resolve, reject) => {
      const { signal } = init
      if (signal?.aborted) return reject(signal.reason as Error)
      const request = new XMLHttpRequest()
      let body: ReadableStreamDefaultController<string> | null = null
      let read = 0

      const fail = (error: unknown) => {
        if (body) body.error(error)
        else reject(error as Error)
      }
      const abort = () => {
        request.abort()
        fail(signal!.reason)
      }
      const pass = () => {
        if (request.responseText.length > read) body?.enqueue(request.responseText.slice(read))
        read = request.responseText.length
      }
      request.open(init.method ?? 'POST', url)
      request.withCredentials = true
      new Headers(init.headers).forEach((value, name) => request.setRequestHeader(name, value))
      request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total)
      request.onreadystatechange = () => {
        if (request.readyState !== XMLHttpRequest.HEADERS_RECEIVED) return
        const stream = new ReadableStream<string>({
          start: (controller) => void (body = controller),
          cancel: () => request.abort(),
        })
        const headers = new Headers()
        for (const name of ['Content-Type', 'Retry-After', 'X-Request-ID']) {
          const value = request.getResponseHeader(name)
          if (value) headers.set(name, value)
        }
        resolve(new Response(stream.pipeThrough(new TextEncoderStream()), { status: request.status, headers }))
      }
      request.onprogress = pass
      request.onload = () => {
        pass()
        body?.close()
      }
      request.onerror = () => fail(new ApiError(0, 'network', 'The connection broke while sending. Check that the backend is running and try again.'))
      request.onloadend = () => signal?.removeEventListener('abort', abort)
      signal?.addEventListener('abort', abort)
      request.send(init.body as string)
    })
}
