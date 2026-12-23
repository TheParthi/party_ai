import { api } from '@/api/client'
import { BackendUrlError, changeBackend, getAccessToken, getSession, restoreSession, signIn, signOut } from '@/api/session'
import { chromeMock } from '~/test/chrome'
import { json, problem, Server, signedInServer, tokens, USER } from '~/test/server'

it('asks for sign-in without contacting the backend when there is no session', async () => {
  const server = new Server()
  await restoreSession()
  expect(getSession()).toEqual({ status: 'signed-out', reason: 'none' })
  expect(server.requests).toHaveLength(0)
})

it('signs in without storing the password or a refresh token', async () => {
  const server = new Server().on('POST /auth/login', tokens())
  await restoreSession()
  await signIn({ email: USER.email, password: 'correct horse battery' })
  expect(getSession()).toMatchObject({ status: 'signed-in', user: { email: USER.email } })
  expect(server.requests[0]!.headers.get('X-QA-Client')).toBe('extension')
  const kept = JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)])
  expect(kept).toContain('csrf-token-1')
  expect(kept).not.toContain('correct horse')
  // The access token is in memory storage only.
  expect(JSON.stringify(await chrome.storage.local.get(null))).not.toContain('"token-1"')
})

it('restores the session after a browser restart', async () => {
  const server = await signedInServer()
  await restoreSession()
  expect(getSession().status).toBe('signed-in')
  expect(server.sent('/auth/refresh')[0]!.headers.get('X-CSRF-Token')).toBe('csrf-0')
})

it('tells an unreachable backend from an ended session', async () => {
  const server = await signedInServer()
  server.on('POST /auth/refresh', () => {
    throw new TypeError('offline')
  })
  await restoreSession()
  expect(getSession().status).toBe('unreachable')
  server.on('POST /auth/refresh', problem(401, 'session_expired'))
  await restoreSession()
  expect(getSession()).toEqual({ status: 'signed-out', reason: 'expired' })
})

it('renews an expired token once for several requests', async () => {
  const server = await signedInServer()
  await restoreSession()
  server
    .on('POST /auth/refresh', tokens('token-2'))
    .on('GET /things', (request) => (request.headers.get('Authorization') === 'Bearer token-2' ? json('fine') : problem(401, 'token_expired')))
  await expect(Promise.all([api.get('/things'), api.get('/things')])).resolves.toEqual(['fine', 'fine'])
  expect(server.sent('/auth/refresh')).toHaveLength(2)
})

it('signs out on the server and forgets everything', async () => {
  const server = await signedInServer()
  server.on('POST /auth/logout', new Response(null, { status: 204 }))
  await restoreSession()
  await chrome.storage.session.set({ 'intent:1': { kind: 'image' } })
  await signOut()
  expect(server.sent('/auth/logout')).toHaveLength(1)
  expect(getAccessToken()).toBeNull()
  expect(await chrome.storage.session.get(null)).toEqual({})
  expect(await chrome.storage.local.get('csrfToken')).toEqual({ csrfToken: null })
})

it.each(['not an address', 'http://example.com', 'ftp://localhost', 'https://user:pass@example.com', 'https://example.com/api'])(
  'refuses the backend address %s',
  async (address) => {
    await expect(changeBackend(address)).rejects.toBeInstanceOf(BackendUrlError)
    expect(chromeMock().permissions.request).not.toHaveBeenCalled()
  },
)

it('changes the backend only with permission, and leaves the old session', async () => {
  await signedInServer()
  await restoreSession()
  chromeMock().permissions.request.mockResolvedValueOnce(false)
  await expect(changeBackend('https://assistant.example.com')).rejects.toThrow('permission')
  expect(getSession().status).toBe('signed-in')
  await changeBackend('https://assistant.example.com/')
  expect(getSession()).toEqual({ status: 'signed-out', reason: 'none' })
  expect(await chrome.storage.local.get('backendUrl')).toEqual({ backendUrl: 'https://assistant.example.com' })
})
