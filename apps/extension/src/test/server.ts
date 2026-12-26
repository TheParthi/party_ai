/** Answers `fetch` like the backend does. */
import type { Schema } from '@quickassist/shared-types'
import { setLocal } from '~/shared/storage'

type Reply = Response | ((request: Request) => Response | Promise<Response>)

export const USER: Schema<'UserOut'> = {
  id: '5b1b1b1b-0000-4000-8000-000000000001',
  email: 'asha@example.com',
  full_name: 'Asha',
  role: 'USER',
  status: 'ACTIVE',
  theme: 'SYSTEM',
  preferences: { response_style: 'BALANCED', target_language: 'English', keep_images: false, programming_language: null, detect_programming_language: true, code_level: null, code_style: null, code_order: null, answer_language: null, question_type: null, custom_instructions: '', field: '', background: '' },
  created_at: '2026-12-01T08:00:00Z',
  last_login_at: null,
  has_password: true,
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
export const problem = (status: number, code: string, message = code) => json({ error: { code, message } }, status)
export const tokens = (access = 'token-1') =>
  json({ access_token: access, token_type: 'bearer', expires_in: 900, csrf_token: `csrf-${access}`, user: USER })

export const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
export function events(...pieces: string[]) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}
const CONVERSATION = '7c7c7c7c-0000-4000-8000-000000000001'
type Done = Partial<Schema<'StreamDone'>>
export const answerEvents = (text: string, conversation: string | null = CONVERSATION, done: Done = {}) => [
  event('start', { request_id: 'r1', conversation_id: conversation, provider: 'Local', model: 'Small model' }),
  event('delta', { text }),
  event('done', { request_id: 'r1', conversation_id: conversation, message_id: crypto.randomUUID(), source_shortened: false, code_checks: [], finish_reason: 'stop', ...done }),
]

export class Server {
  requests: { method: string; path: string; body: unknown; headers: Headers }[] = []
  private routes = new Map<string, Reply[]>()

  constructor() {
    const real = globalThis.fetch
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      if (input.startsWith('data:')) return real(input)
      const { signal, ...rest } = init
      signal?.throwIfAborted()
      const request = new Request(input, rest)
      const { pathname } = new URL(request.url)
      const path = pathname.replace('/api/v1', '')
      const text = await request.clone().text()
      this.requests.push({ method: request.method, path, body: text ? JSON.parse(text) : null, headers: request.headers })
      const replies = this.routes.get(`${request.method} ${path}`)
      const reply = replies && replies.length > 1 ? replies.shift() : replies?.[0]
      if (!reply) throw new Error(`No reply for ${request.method} ${path}`)
      return typeof reply === 'function' ? reply(request) : reply.clone()
    })
  }
  /** Replies are used in order; the last one stays. */
  on(route: string, ...replies: Reply[]) {
    this.routes.set(route, replies)
    return this
  }
  sent(path: string) {
    return this.requests.filter((request) => request.path === path)
  }
}

/** A backend where a session cookie already exists. */
export async function signedInServer() {
  await setLocal({ csrfToken: 'csrf-0' })
  return new Server().on('POST /auth/refresh', tokens())
}
