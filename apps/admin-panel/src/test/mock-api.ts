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
  const error = {
    code,
    message,
    details: extra.details ?? null,
    request_id: 'req-test-1',
  }
  return Response.json({ error }, { status, headers: extra.headers })
}

export const page = <T>(items: T[], total = items.length) => ({
  items,
  total,
  limit: 25,
  offset: 0,
})

export function user(changes: Partial<Schema<'UserOut'>> = {}): Schema<'UserOut'> {
  return {
    id: 'user-1',
    email: 'asha@example.com',
    full_name: 'Asha Rao',
    role: 'USER',
    status: 'ACTIVE',
    theme: 'SYSTEM',
    preferences: { response_style: 'BALANCED', target_language: 'English', keep_images: false, programming_language: null, detect_programming_language: true, code_level: null, custom_instructions: '', field: '', background: '' },
    last_login_at: null,
    has_password: true,
    created_at: '2026-12-01T06:00:00Z',
    ...changes,
  }
}

export const admin = (changes: Partial<Schema<'UserOut'>> = {}) =>
  user({
    id: 'admin-1',
    email: 'owner@example.com',
    full_name: 'Owner',
    role: 'SUPER_ADMIN',
    ...changes,
  })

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

export const settings = (changes: Partial<Schema<'RuntimeSettings'>> = {}): Schema<'RuntimeSettings'> => ({
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  usage_period_days: 30,
  requests_per_minute: 20,
  max_message_chars: 16000,
  max_context_chars: 20000,
  max_image_megabytes: 5,
  max_images_per_message: 4,
  max_image_megapixels: 40,
  max_image_side: 2560,
  image_thinking: 'LOW',
  image_retention_days: 7,
  conversation_retention_days: null,
  coding_languages: ['Java', 'Python'],
  coding_max_output_tokens: 4096,
  coding_instruction: '',
  speech_enabled: true,
  speech_max_minutes: 180,
  max_output_tokens: 1024,
  signup_enabled: true,
  extension_free_for_all: false,
  desktop_free_for_all: false,
  online_payment_enabled: true,
  payment_note: '',
  extension_store_url: '',
  business_name: '',
  business_address: '',
  support_email: '',
  support_phone: '',
  complaints_person: '',
  refund_days: 7,
  max_request_cost: '10.00',
  request_timeout_seconds: 60,
  max_retries: 2,
  system_instruction: 'Be helpful.',
  max_history_messages: 20,
  max_context_tokens: 8000,
  summarize_history: true,
  classify_with_ai: true,
  safety_margin_percent: 10,
  unpriced_policy: 'ALLOW',
  unpriced_request_charge: '2.00',
  usd_to_inr_rate: null,
  ...changes,
})

export const systemStatus = (changes: Partial<Schema<'SystemStatus'>> = {}): Schema<'SystemStatus'> => ({
  environment: 'development',
  version: '0.4.0',
  database: 'ok',
  schema_revision: '0002',
  credential_encryption: 'configured',
  ai_enabled: true,
  ...changes,
})

export const route = (changes: Partial<Schema<'RouteOut'>> = {}): Schema<'RouteOut'> => ({
  task_type: 'GENERAL_TEXT',
  is_available: true,
  is_enabled: true,
  timeout_seconds: null,
  max_retries: null,
  required_capabilities: [],
  targets: [routeTarget()],
  updated_at: '2026-12-20T06:00:00Z',
  ...changes,
})

export const routeTarget = (changes: Partial<Schema<'RouteTargetOut'>> = {}): Schema<'RouteTargetOut'> => ({
  priority: 1,
  model_id: 'model-1',
  model_name: 'Gemini Flash',
  model_identifier: 'gemini-flash',
  provider_id: 'provider-1',
  provider_name: 'Google Gemini',
  problem: null,
  ...changes,
})

export function budget(changes: Partial<Schema<'BudgetLimitOut'>> = {}): Schema<'BudgetLimitOut'> {
  return {
    id: 'budget-1',
    scope: 'GLOBAL',
    user_id: null,
    user_email: null,
    period: 'MONTHLY',
    amount: '500.000000',
    currency: 'INR',
    warning_threshold_percent: 80,
    is_enabled: true,
    updated_at: '2026-12-20T06:00:00Z',
    status: {
      period: 'MONTHLY',
      amount: '500.000000',
      used: '120.50',
      reserved: '2.40',
      remaining: '377.10',
      currency: 'INR',
      warning_threshold_percent: 80,
      state: 'OK',
      resets_at: '2026-12-31T18:30:00Z',
      runs_out_at: null,
    },
    ...changes,
  }
}

export const budgets = (...limits: Schema<'BudgetLimitOut'>[]): Schema<'BudgetsOut'> => ({
  limits,
  safety_margin_percent: 10,
  unpriced_enabled_models: 0,
})

export const usageTotals = (changes: Partial<Schema<'UsageTotals'>> = {}): Schema<'UsageTotals'> => ({
  requests: 0,
  succeeded: 0,
  failed: 0,
  cancelled: 0,
  rejected: 0,
  input_tokens: 0,
  output_tokens: 0,
  total_tokens: 0,
  estimated_cost: '0',
  requests_without_cost: 0,
  budget_charge: '0',
  fallback_requests: 0,
  average_latency_ms: null,
  ...changes,
})

export const usageSummary = (changes: Partial<Schema<'UsageSummary'>> = {}): Schema<'UsageSummary'> => ({
  since: '2026-12-16T18:30:00Z',
  until: '2026-12-20T06:00:00Z',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  totals: usageTotals(),
  by_provider: [],
  by_model: [],
  by_user: [],
  by_task: [],
  by_day: [],
  ...changes,
})

export function usageRecord(changes: Partial<Schema<'UsageOut'>> = {}): Schema<'UsageOut'> {
  return {
    id: 'usage-1',
    request_id: 'request-1',
    created_at: '2026-12-20T05:00:00Z',
    user_id: 'user-1',
    user_email: 'asha@example.com',
    provider_id: 'provider-1',
    provider_name: 'Google Gemini',
    model_id: 'model-1',
    model_name: 'Gemini Flash',
    task_type: 'GENERAL_TEXT',
    language: null,
    code_check: null,
    category: 'SUMMARIZE',
    prompt_template: 'text.summarize@1',
    status: 'SUCCESS',
    error_category: null,
    input_tokens: 40,
    output_tokens: 210,
    total_tokens: 250,
    token_source: 'PROVIDER',
    latency_ms: 830,
    estimated_cost: '0.007480',
    cost_status: 'ESTIMATED',
    budget_charge: '0.008228',
    currency: 'INR',
    is_streamed: false,
    used_fallback: false,
    attempts: [
      {
        provider: 'Google Gemini',
        model: 'gemini-flash',
        error: null,
        latency_ms: 800,
      },
    ],
    ...changes,
  }
}
