import { mockIPC } from '@tauri-apps/api/mocks'
import { transport } from './transport'

const URL_ = 'http://localhost:8200/api/v1/x'
type Events = { onmessage: (message: unknown) => void }
type Request = { token: string | null; headers: Record<string, string>; body: string | null; method: string }

function rust(run: (events: Events, request: Request) => unknown) {
  const commands: string[] = []
  mockIPC((command, payload) => {
    commands.push(command)
    const { events, request } = (payload ?? {}) as { events: Events; request: Request }
    return command === 'http_request' ? run(events, request) : null
  })
  return commands
}
const bytes = (...values: number[]) => new Uint8Array(values).buffer

test('gives the answer as it arrives, and the label of the token instead of a header', async () => {
  let seen!: Request
  rust((events, request) => {
    seen = request
    events.onmessage({ status: 201, headers: { 'x-request-id': 'r1' } })
    // A letter can be split between two pieces.
    events.onmessage(bytes(0xe2, 0x82))
    events.onmessage(bytes(0xac))
    events.onmessage(null)
  })
  const response = await transport(URL_, { method: 'POST', body: '{}', headers: { Authorization: 'Bearer session-4', 'Content-Type': 'application/json' } })
  expect(response.status).toBe(201)
  expect(response.headers.get('X-Request-ID')).toBe('r1')
  expect(await response.text()).toBe('€')
  expect(seen).toMatchObject({ method: 'POST', token: 'session-4', body: '{}', headers: { 'content-type': 'application/json' } })
  expect(JSON.stringify(seen.headers)).not.toContain('session-4')
})

test('an answer without a body is allowed to have none', async () => {
  rust((events) => {
    events.onmessage({ status: 204, headers: {} })
    events.onmessage(null)
  })
  expect((await transport(URL_, {})).status).toBe(204)
})

test('a server that is not there is an error like that of fetch', async () => {
  rust(() => Promise.reject('no'))
  await expect(transport(URL_, {})).rejects.toBeInstanceOf(TypeError)
})

test('a connection that breaks in the middle ends the body with an error', async () => {
  let fail!: (reason: string) => void
  rust((events) => {
    events.onmessage({ status: 200, headers: {} })
    events.onmessage(bytes(65))
    return new Promise((_, reject) => (fail = reject))
  })
  const response = await transport(URL_, {})
  const reading = response.text()
  fail('broke')
  await expect(reading).rejects.toThrow('broke')
})

test('stopping tells Rust to close the connection', async () => {
  const commands = rust((events) => {
    events.onmessage({ status: 200, headers: {} })
    return new Promise(() => undefined)
  })
  const stop = new AbortController()
  const response = await transport(URL_, { signal: stop.signal })
  const reading = response.text()
  stop.abort()
  await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
  expect(commands).toEqual(['http_request', 'http_abort'])
  await expect(transport(URL_, { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(commands).toHaveLength(2)
})
