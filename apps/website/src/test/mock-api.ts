export type MockCall = {
  method: string
  /** Without /api/v1 and without the query. */
  path: string
  body: unknown
  headers: Headers
}
type Answer = Response | object | null | undefined
type Handler = Answer | ((call: MockCall) => Answer | Promise<Answer>)
export type Routes = Record<string, Handler>

/**
 * Replaces fetch. Keys are "METHOD /path" below /api/v1; a value is the JSON body, or a function that
 * returns a body or a Response. `undefined` answers 204. A call without a route fails the request loudly.
 */
export function mockApi(initial: Routes) {
  const routes: Routes = { ...initial }
  const log: MockCall[] = []

  const mock = vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost')
    const call: MockCall = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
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
export function fail(status: number, code: string, message: string, details: unknown = null) {
  return Response.json({ error: { code, message, details, request_id: 'req-test-1' } }, { status })
}
