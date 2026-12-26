/** Answers in place of the Rust part. */
import { emit } from '@tauri-apps/api/event'
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import type { Schema } from '@quickassist/shared-types'
import type { Settings } from '~/native'

export const USER: Schema<'UserOut'> = {
  id: '5b1b1b1b-0000-4000-8000-000000000001',
  email: 'asha@example.com',
  full_name: 'Asha Rao',
  role: 'USER',
  status: 'ACTIVE',
  theme: 'SYSTEM',
  preferences: { response_style: 'BALANCED', target_language: 'English', keep_images: false, programming_language: null, detect_programming_language: true, code_level: null, code_style: null, code_order: null, answer_language: null, question_type: null, custom_instructions: '', field: '', background: '' },
  created_at: '2026-12-01T08:00:00Z',
  last_login_at: null,
  has_password: true,
}
const CONFIG: Schema<'AssistantConfig'> = {
  version: '0.18.3',
  ai_enabled: true,
  ready: ['GENERAL_TEXT', 'IMAGE', 'CODING'],
  max_message_chars: 1_000,
  max_context_chars: 1_500,
  coding_languages: ['Java', 'Python'],
  max_image_megabytes: 5,
  max_images_per_message: 4,
  image_retention_days: 7,
  conversation_retention_days: null,
  speech: { model: 'Parakeet', languages: ['English'], max_minutes: 180 },
  website_url: 'http://localhost:5200',
}
export const ALLOWANCE: Schema<'ProductAccess'> = {
  product: 'DESKTOP',
  source: 'FREE',
  plan_name: 'Free',
  allowances: [
    { kind: 'TEXT', used: 3, limit: 20, extra: 0, runs_out_at: null },
    { kind: 'IMAGE', used: 4, limit: 5, extra: 0, runs_out_at: null },
    { kind: 'AUDIO', used: 150, limit: 900, extra: 0, runs_out_at: null },
  ],
  renews_at: '2027-01-11T00:00:00Z',
  ends_at: null,
}

/** What the server tells everybody. */
export const SITE = {
  signup_enabled: true,
  google_sign_in: true,
  website_url: 'http://localhost:5200',
  products: [
    {
      product: 'DESKTOP',
      plans: [
        { id: 'free', name: 'Free', is_free: true, is_recommended: false, price: '0', period_days: 30, text_limit: 20, image_limit: 5, audio_minutes: 15 },
        { id: 'plus', name: 'Plus', is_free: false, is_recommended: true, price: '199.00', period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 },
      ],
    },
  ],
}

type Events = { onmessage: (message: unknown) => void }
export type HttpRequest = { id: string; method: string; url: string; token: string | null; headers: Record<string, string>; body: string | null }
type Answer = { status?: number; headers?: Record<string, string>; body?: unknown }
type Handler = (request: HttpRequest) => Answer | null

const bytes = (text: string) => new TextEncoder().encode(text).buffer

export class Rust {
  settings: Settings = {
    revision: 1,
    backendUrl: 'http://localhost:8200',
    startMinimized: false,
    startWithWindows: false,
    closeToTray: null,
    welcomed: true,
    microphone: null,
    shortcutsOn: false,
    copySelection: true,
    answerCaptures: true,
    opacity: 95,
    barTheme: 'DARK',
    version: '0.18.3',
  }
  auth: { accessToken: string; user: typeof USER } | null = { accessToken: 'session-1', user: USER }
  calls: { command: string; args: Record<string, unknown> }[] = []
  requests: HttpRequest[] = []
  /** Replies of other commands. */
  commands: Record<string, (args: Record<string, unknown>) => unknown> = {}
  /** Null means the server cannot be reached. */
  http: Record<string, Handler> = {
    'GET /health': () => ({ body: { status: 'ok' } }),
    'GET /assistant/config': () => ({ body: CONFIG }),
    'GET /conversations': () => ({ body: { items: [], total: 0, limit: 12, offset: 0 } }),
  }

  constructor() {
    mockWindows('main')
    mockIPC((command, payload) => this.answer(command, (payload ?? {}) as Record<string, unknown>), { shouldMockEvents: true })
  }

  called = (command: string) => this.calls.filter((call) => call.command === command).map(({ args }) => args)
  emit = (name: string, payload: unknown) => emit(name, payload)

  private answer(command: string, args: Record<string, unknown>): unknown {
    this.calls.push({ command, args })
    if (this.commands[command]) return this.commands[command](args)
    switch (command) {
      case 'settings_get':
        return this.settings
      case 'settings_change':
        return (this.settings = { ...this.settings, ...(args.change as Partial<Settings>), revision: this.settings.revision + 1 })
      case 'session_load':
        return { backendUrl: this.settings.backendUrl, canRenew: this.auth !== null }
      case 'session_auth':
        return this.auth
      case 'http_request':
        return this.send(args.request as HttpRequest, args.events as Events)
    }
    return null
  }

  private send(request: HttpRequest, events: Events) {
    this.requests.push(request)
    const path = new URL(request.url).pathname.replace('/api/v1', '')
    const handler = this.http[`${request.method} ${path}`]
    const answer = handler ? handler(request) : { status: 404, body: { error: { code: 'not_found', message: `No reply for ${path}` } } }
    if (!answer) throw 'The backend could not be reached.'
    const { status = 200, headers = { 'content-type': 'application/json' }, body } = answer
    events.onmessage({ status, headers })
    if (body !== undefined) events.onmessage(bytes(typeof body === 'string' ? body : JSON.stringify(body)))
    events.onmessage(null)
    return null
  }
}
