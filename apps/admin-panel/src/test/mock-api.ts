import type { Schema } from '@quickassist/shared-types'

export type MockCall = {
  method: string
  /** Without /api/v1 and without the query. */
  path: string
  query: Record<string, string>
  body: unknown
  headers: Headers
}
type Answer = Response | object | null | undefined
type Handler = Answer | ((call: MockCall) => Answer | Promise<Answer>)

/**
 * Replaces fetch. Keys are "METHOD /path" below /api/v1; a value is the JSON body, or a function that
 * returns a body or a Response. `undefined` answers 204. A call without a route fails the request loudly.
 *
 *   const server = mockApi({ 'GET /users': page([user()]), 'POST /users': () => fail(409, 'email_in_use', '...') })
 *   server.calls('POST /users')[0].body
 *   server.on('GET /users', page([]))   // change an answer later
 */
export function mockApi(initial: Record<string, Handler>) {
  const routes: Record<string, Handler> = { ...initial }
  const log: MockCall[] = []

  const mock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost')
    const call: MockCall = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      query: Object.fromEntries(url.searchParams),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init.headers),
    }
    log.push(call)
    const key = `${call.method} ${call.path}`
    if (!(key in routes)) return fail(501, 'no_mock', `No mock for ${key}`)
    const route = routes[key]
    const answer = typeof route === 'function' ? await route(call) : route
    if (answer instanceof Response) return answer.clone()
    return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer)
  })
  vi.stubGlobal('fetch', mock)

  return {
    calls: (key: string) => log.filter((call) => `${call.method} ${call.path}` === key),
    on: (key: string, handler: Handler) => {
      routes[key] = handler
    },
  }
}

/** An error in the backend's shape. */
export function fail(
  status: number,
  code: string,
  message: string,
  extra: { details?: unknown; headers?: HeadersInit } = {},
) {
  const error = { code, message, details: extra.details ?? null, request_id: 'req-test-1' }
  return Response.json({ error }, { status, headers: extra.headers })
}

export const page = <T>(items: T[], total = items.length) => ({ items, total, limit: 25, offset: 0 })

export function user(changes: Partial<Schema<'UserOut'>> = {}): Schema<'UserOut'> {
  return {
    id: 'user-1',
    email: 'asha@example.com',
    full_name: 'Asha Rao',
    role: 'USER',
    status: 'ACTIVE',
    theme: 'SYSTEM',
    last_login_at: null,
    created_at: '2026-12-01T06:00:00Z',
    ...changes,
  }
}

export const admin = (changes: Partial<Schema<'UserOut'>> = {}) =>
  user({ id: 'admin-1', email: 'owner@example.com', full_name: 'Owner', role: 'SUPER_ADMIN', ...changes })

export const tokens = (who = admin()): Schema<'TokenResponse'> => ({
  access_token: 'access-1',
  token_type: 'bearer',
  expires_in: 900,
  user: who,
})

export function auditEntry(changes: Partial<Schema<'AuditEntry'>> = {}): Schema<'AuditEntry'> {
  return {
    id: 'entry-1',
    created_at: '2026-12-20T06:00:00Z',
    actor_id: 'admin-1',
    actor_email: 'owner@example.com',
    action: 'auth.login',
    outcome: 'SUCCESS',
    resource_type: null,
    resource_id: null,
    ip_address: '127.0.0.1',
    request_id: 'req-1',
    details: null,
    ...changes,
  }
}

/** A new installation: nothing set up, nothing used. */
export function overview(changes: Partial<Schema<'Overview'>> = {}): Schema<'Overview'> {
  return {
    ai_enabled: true,
    users: { total: 1, active: 1 },
    providers: { total: 0, configured: 0, enabled: 0 },
    active_models: 0,
    month: {
      since: '2026-11-30T18:30:00Z',
      requests: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
      rejected: 0,
      total_tokens: 0,
      requests_without_tokens: 0,
      estimated_cost: '0',
      requests_without_cost: 0,
      currency: 'INR',
    },
    monthly_budget: null,
    provider_health: [],
    recent_activity: [],
    ...changes,
  }
}
