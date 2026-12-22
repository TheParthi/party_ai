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

export function provider(changes: Partial<Schema<'ProviderDetail'>> = {}): Schema<'ProviderDetail'> {
  return {
    id: 'provider-1',
    name: 'Google Gemini',
    provider_type: 'gemini',
    type_name: 'Google Gemini',
    base_url: null,
    is_enabled: true,
    configuration_status: 'CONFIGURED',
    connection_status: 'HEALTHY',
    last_test_at: '2026-12-20T06:00:00Z',
    last_test_latency_ms: 240,
    last_success_at: '2026-12-20T06:00:00Z',
    last_failure_at: null,
    last_failure_category: null,
    capabilities: ['TEXT_INPUT', 'TEXT_OUTPUT', 'STREAMING'],
    credential: {
      id: 'key-1',
      status: 'ACTIVE',
      masked_hint: '••••9999',
      created_at: '2026-12-19T06:00:00Z',
      updated_at: '2026-12-19T06:00:00Z',
      last_success_at: '2026-12-20T06:00:00Z',
      last_failure_at: null,
      last_failure_category: null,
      retired_at: null,
    },
    created_at: '2026-12-19T06:00:00Z',
    updated_at: '2026-12-19T06:00:00Z',
    credential_history: [],
    ...changes,
  }
}

export const providerTypes: Schema<'ProviderType'>[] = [
  {
    type: 'gemini',
    display_name: 'Google Gemini',
    description: 'Gemini models through the Google AI Studio API.',
    default_base_url: 'https://generativelanguage.googleapis.com/v1beta',
    key_page_url: 'https://aistudio.google.com/apikey',
    setup_hint: 'Create a key in Google AI Studio.',
    capabilities: ['TEXT_INPUT', 'TEXT_OUTPUT', 'STREAMING'],
  },
  {
    type: 'openai_compatible',
    display_name: 'OpenAI-compatible server',
    description: 'Any server that offers the same API.',
    default_base_url: null,
    key_page_url: null,
    setup_hint: 'Enter the address up to and including /v1.',
    capabilities: ['TEXT_INPUT', 'TEXT_OUTPUT', 'STREAMING'],
  },
]

export const connectionTest = (changes: Partial<Schema<'ConnectionTest'>> = {}): Schema<'ConnectionTest'> => ({
  ok: true,
  latency_ms: 180,
  tested_at: '2026-12-20T06:00:00Z',
  error_category: null,
  message: 'The connection works.',
  ...changes,
})

export function model(changes: Partial<Schema<'ModelOut'>> = {}): Schema<'ModelOut'> {
  return {
    id: 'model-1',
    provider_id: 'provider-1',
    provider_name: 'Google Gemini',
    provider_enabled: true,
    model_identifier: 'gemini-flash',
    display_name: 'Gemini Flash',
    is_enabled: true,
    supports_text_input: true,
    supports_text_output: true,
    supports_image_input: false,
    supports_streaming: true,
    context_window: 100000,
    max_output_tokens: 8192,
    limits_verified: true,
    input_price_per_million: '8.500000',
    output_price_per_million: '34.000000',
    price_currency: 'INR',
    price_verified: false,
    price_source: null,
    config_source: 'PROVIDER_DISCOVERY',
    availability: 'AVAILABLE',
    last_validated_at: '2026-12-20T06:00:00Z',
    last_validation_error: null,
    created_at: '2026-12-19T06:00:00Z',
    updated_at: '2026-12-19T06:00:00Z',
    ...changes,
  }
}
