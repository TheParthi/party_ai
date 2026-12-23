/** The lowest layer: one request, one error type. It knows nothing about sessions. */

export type FieldProblem = { field: string; message: string }

type ErrorBody = { error?: { code?: string; message?: string; details?: unknown; request_id?: string | null } }

export class ApiError extends Error {
  /** 0 when the server could not be reached. */
  readonly status: number
  readonly code: string
  readonly details: unknown
  readonly requestId: string | null
  /** Seconds to wait, from a 429 answer. */
  readonly retryAfter: number | null

  constructor(
    status: number,
    code: string,
    message: string,
    extra: { details?: unknown; requestId?: string | null; retryAfter?: number | null } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = extra.details ?? null
    this.requestId = extra.requestId ?? null
    this.retryAfter = extra.retryAfter ?? null
  }

  /** The request may work if it is simply sent again. */
  get isTemporary() {
    return this.status === 0 || this.status >= 500
  }

  get fields(): FieldProblem[] {
    if (!Array.isArray(this.details)) return []
    return this.details.filter(
      (item): item is FieldProblem => typeof item?.field === 'string' && typeof item?.message === 'string',
    )
  }
}

let origin = ''
let credentials: RequestCredentials = 'same-origin'
type Transport = (url: string, init: RequestInit) => Promise<Response>
let transport: Transport | undefined

/** For clients that do not live on the backend's own origin, such as the extension. */
export function configureHttp(options: { origin: string; credentials: RequestCredentials; transport?: Transport }) {
  origin = options.origin.replace(/\/+$/, '')
  credentials = options.credentials
  transport = options.transport
}

export type Query = Record<string, string | number | boolean | null | undefined>

export function apiUrl(path: string, query?: Query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  const search = params.toString()
  return `${origin}/api/v1${path}${search ? `?${search}` : ''}`
}

export async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await (transport ?? fetch)(url, { credentials, ...init })
  } catch (cause) {
    if (init.signal?.aborted) throw cause
    throw new ApiError(0, 'network', 'The backend could not be reached. Check that it is running and try again.')
  }
}

export async function toApiError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as ErrorBody | null
  const wait = Number(response.headers.get('Retry-After'))
  return new ApiError(
    response.status,
    body?.error?.code ?? 'http_error',
    body?.error?.message ?? `The backend did not answer as expected (status ${response.status}).`,
    {
      details: body?.error?.details,
      requestId: body?.error?.request_id ?? response.headers.get('X-Request-ID'),
      retryAfter: Number.isFinite(wait) && wait > 0 ? wait : null,
    },
  )
}

export async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) throw await toApiError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}
