import { restoreSession, getSession } from '@/api/session'
import { beginSignIn, finishSignIn, watchForSignIn } from '~/background/sign-in'
import { getSignIn, setLocal } from '~/shared/storage'
import { chromeMock, TAB } from '~/test/chrome'
import { json, problem, Server, tokens, USER } from '~/test/server'
import { signInWithBrowser } from './sign-in'
import { signIn } from './tokens'

const SITE = 'https://party.example'
const SECRET = 'the-secret-of-this-sign-in'
const begun = (url = `${SITE}/connect/abc`) => json({ secret: SECRET, url, code: 'KX4-9TP', expires_in: 600 }, 201)
const FINISH = 'POST /auth/browser/finish'
const website = () => new Server().on('POST /auth/browser', begun()).on('GET /public/site', json({ website_url: SITE }))
const auth = async () => (await chrome.storage.session.get('auth')).auth as { accessToken: string } | undefined

describe('the service worker', () => {
  it('opens the website beside the page, and keeps the secret out of the address and the answer', async () => {
    const server = website()
    const reply = await beginSignIn(7)
    expect(reply).toEqual({ ok: true, code: 'KX4-9TP' })
    expect(chromeMock().tabs.create.mock.calls).toEqual([[{ url: `${SITE}/connect/abc`, openerTabId: 7 }]])
    expect(await getSignIn()).toMatchObject({ secret: SECRET, website: SITE })
    expect(JSON.stringify(await chrome.storage.local.get(null))).not.toContain(SECRET)
    for (const { headers } of server.requests) expect(headers.get('X-QA-Client')).toBe('extension')
  })

  it.each(['https://evil.example/connect/abc', 'javascript:alert(1)', 'chrome://settings', 'http://party.example/connect/abc'])('never opens %s', async (url) => {
    website().on('POST /auth/browser', begun(url))
    expect(await beginSignIn(null)).toMatchObject({ ok: false })
    expect(chromeMock().tabs.create).not.toHaveBeenCalled()
    expect(await getSignIn()).toBeNull()
  })

  it('finishes alone when the website is done, and nowhere else', async () => {
    const server = website().on(FINISH, tokens())
    await beginSignIn(null)
    for (const url of [undefined, `${SITE}/connect/abc`, 'https://evil.example/connect/done', `https://evil.example/?at=${SITE}/connect/done`, `${SITE}/connect/done/more`]) await watchForSignIn(url)
    expect(server.sent('/auth/browser/finish')).toHaveLength(0)
    await watchForSignIn(`${SITE}/connect/done?from=google`)
    expect(server.sent('/auth/browser/finish').map(({ body }) => body)).toEqual([{ secret: SECRET }])
    expect(await auth()).toMatchObject({ accessToken: 'token-1' })
    expect(await getSignIn()).toBeNull()
    // The panel asks a moment later.
    expect(await finishSignIn()).toEqual({ ok: true })
    expect(server.sent('/auth/browser/finish')).toHaveLength(1)
  })

  it('asks the server once for everyone who asks at the same time', async () => {
    const server = website().on(FINISH, tokens())
    await beginSignIn(null)
    expect(await Promise.all([finishSignIn(), finishSignIn(), watchForSignIn(`${SITE}/connect/done`)])).toEqual([{ ok: true }, { ok: true }, undefined])
    expect(server.sent('/auth/browser/finish')).toHaveLength(1)
  })

  it('keeps waiting after "not yet" and a broken connection, and stops when it is over', async () => {
    website().on(
      FINISH,
      problem(409, 'not_confirmed'),
      () => {
        throw new TypeError('offline')
      },
      problem(410, 'sign_in_over'),
    )
    await beginSignIn(null)
    expect(await finishSignIn()).toMatchObject({ code: 'not_confirmed' })
    expect(await finishSignIn()).toMatchObject({ status: 0 })
    expect(await getSignIn()).not.toBeNull()
    expect(await finishSignIn()).toMatchObject({ code: 'sign_in_over' })
    expect(await getSignIn()).toBeNull()
  })

  it('never sends the secret to another server, nor after its time, and forgets it when somebody signs in otherwise', async () => {
    const server = website().on(FINISH, tokens()).on('POST /auth/login', tokens('token-9'))
    await beginSignIn(null)
    await setLocal({ backendUrl: 'https://other.example' })
    expect(await finishSignIn()).toMatchObject({ code: 'sign_in_over' })
    await setLocal({ backendUrl: 'http://localhost:8200' })
    await beginSignIn(null)
    vi.spyOn(Date, 'now').mockReturnValue(new Date().getTime() + 601_000)
    expect(await finishSignIn()).toMatchObject({ code: 'sign_in_over' })
    vi.restoreAllMocks()
    await beginSignIn(null)
    await signIn({ email: USER.email, password: 'correct horse battery' })
    expect(await getSignIn()).toBeNull()
    expect(server.sent('/auth/browser/finish')).toHaveLength(0)
  })
})

describe('the panel', () => {
  beforeEach(() => {
    history.replaceState(null, '', `?tab=${TAB.id}`)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => vi.useRealTimers())

  it('shows the code, and is signed in once the person has confirmed', async () => {
    const server = website().on(FINISH, problem(409, 'not_confirmed'), problem(429, 'rate_limited'), tokens())
    const onCode = vi.fn()
    const waiting = signInWithBrowser(onCode, new AbortController().signal)
    await vi.waitFor(() => expect(onCode).toHaveBeenCalledWith('KX4-9TP'))
    await vi.advanceTimersByTimeAsync(4_100)
    expect(server.sent('/auth/browser/finish')).toHaveLength(2)
    // After "too many" it asks less often.
    await vi.advanceTimersByTimeAsync(8_000)
    expect(server.sent('/auth/browser/finish')).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(2_100)
    await waiting
    expect(await auth()).toMatchObject({ accessToken: 'token-1' })
  })

  it('says when it is over', async () => {
    website().on(FINISH, problem(410, 'sign_in_over'))
    const waiting = signInWithBrowser(vi.fn(), new AbortController().signal)
    const refused = expect(waiting).rejects.toMatchObject({ code: 'sign_in_over', status: 410 })
    await vi.advanceTimersByTimeAsync(2_500)
    await refused
  })

  it('forgets the sign-in when it is cancelled', async () => {
    const server = website()
    const stop = new AbortController()
    const onCode = vi.fn()
    const waiting = signInWithBrowser(onCode, stop.signal)
    await vi.waitFor(() => expect(onCode).toHaveBeenCalled())
    stop.abort()
    await expect(waiting).rejects.toBe(stop.signal.reason)
    expect(await getSignIn()).toBeNull()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(server.sent('/auth/browser/finish')).toHaveLength(0)
  })

  it('takes up a sign-in that was confirmed while it was closed', async () => {
    website().on(FINISH, tokens())
    await beginSignIn(null)
    await restoreSession()
    expect(getSession()).toMatchObject({ status: 'signed-in', user: { email: USER.email } })
  })
})
