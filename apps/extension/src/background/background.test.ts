import type { Intent } from '@/shared/intents'
import { receiveIntents } from '~/shared/intents'
import { answerEvents, events, json, problem, Server, signedInServer, tokens, USER } from '~/test/server'
import { chromeMock, event, EXTENSION_ID, TAB, type ChromeMock } from '~/test/chrome'

let browser: ChromeMock
let seen: Intent[]
beforeEach(async () => {
  browser = chromeMock()
  seen = []
  receiveIntents(TAB.id!, (intent) => seen.push(intent))
  vi.resetModules()
  await import('./index')
})
const select = (text: string) => browser.scripting.executeScript.mockResolvedValueOnce([{ result: { text, title: 'A page', url: TAB.url } }])

it('keeps storage out of reach of web pages', () => {
  for (const area of [browser.storage.local, browser.storage.session]) {
    expect(area.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' })
  }
})

it('opens the panel for a shortcut before doing anything else', async () => {
  select('Some text')
  browser.commands.onCommand.dispatch('ask-selection', TAB)
  expect(browser.sidePanel.setOptions).toHaveBeenCalledWith({ tabId: 7, path: 'panel.html?tab=7', enabled: true })
  expect(browser.sidePanel.open).toHaveBeenCalledWith({ tabId: 7 })
  await vi.waitFor(() => expect(seen).toMatchObject([{ kind: 'selection', action: 'ASK', selection: { text: 'Some text' } }]))
  browser.commands.onCommand.dispatch('open-coding', TAB)
  await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ kind: 'open', mode: 'code' }))
})

it('gives every command its intent, and opens the panel only for those that show something', async () => {
  const seenAfter = async (command: string) => {
    browser.sidePanel.open.mockClear()
    const before = seen.length
    browser.commands.onCommand.dispatch(command, TAB)
    await vi.waitFor(() => expect(seen.length).toBe(before + 1))
    return [seen.at(-1), browser.sidePanel.open.mock.calls.length] as const
  }
  expect(await seenAfter('analyse-image')).toMatchObject([{ kind: 'analyse' }, 1])
  expect(await seenAfter('stop-answer')).toMatchObject([{ kind: 'stop' }, 0])
  expect(await seenAfter('clear-conversation')).toMatchObject([{ kind: 'clear' }, 0])
})

it('says so when nothing is selected', async () => {
  select('')
  browser.commands.onCommand.dispatch('ask-selection', TAB)
  await vi.waitFor(() => expect(seen[0]).toMatchObject({ kind: 'problem', message: expect.stringContaining('No text is selected') as string }))
})

it('answers under the selected text, without the panel', async () => {
  browser.commands.onCommand.dispatch('answer-selection', TAB)
  await vi.waitFor(() => expect(browser.scripting.executeScript).toHaveBeenCalledTimes(2))
  expect(browser.scripting.executeScript.mock.calls).toMatchObject([
    [{ target: { tabId: 7 }, files: ['content/selection.js'] }],
    [{ target: { tabId: 7 }, args: ['ANSWER', ''] }],
  ])
  browser.contextMenus.onClicked.dispatch({ menuItemId: 'EXPLAIN', selectionText: 'From the menu' }, TAB)
  await vi.waitFor(() => expect(browser.scripting.executeScript).toHaveBeenLastCalledWith(expect.objectContaining({ args: ['EXPLAIN', 'From the menu'] })))
  expect(browser.sidePanel.open).not.toHaveBeenCalled()
  expect(seen).toEqual([])
})

it('answers in the panel where Chrome lets no script in', async () => {
  browser.contextMenus.onClicked.dispatch({ menuItemId: 'EXPLAIN', selectionText: 'From the menu' }, { ...TAB, url: 'chrome://settings' })
  expect(browser.sidePanel.open).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(seen[0]).toMatchObject({ kind: 'selection', action: 'EXPLAIN', selection: { text: 'From the menu' } }))
  browser.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access'))
  browser.contextMenus.onClicked.dispatch({ menuItemId: 'SUMMARIZE', selectionText: 'More' }, TAB)
  await vi.waitFor(() => expect(seen[1]).toMatchObject({ kind: 'selection', action: 'SUMMARIZE', selection: { text: 'More' } }))
})

it('tells a page its keys, and runs only commands it knows', async () => {
  browser.permissions.getAll.mockResolvedValue({ origins: ['<all_urls>'] })
  browser.permissions.contains.mockResolvedValue(true)
  await chrome.storage.local.set({ keys: { 'answer-selection': 'Ctrl+Shift+K', 'explain-selection': null } })
  const sender = { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }
  const ask = (message: object) => new Promise((resolve) => browser.runtime.onMessage.dispatch(message, sender, resolve))
  const setup = (await ask({ type: 'page-setup' })) as { on: boolean; keys: Record<string, string> }
  expect(setup).toMatchObject({ on: true, bar: false, keys: { 'answer-selection': 'Ctrl+Shift+K', 'toggle-panel': 'Alt+Q' } })
  expect(setup.keys).not.toHaveProperty('explain-selection')
  await ask({ type: 'command', command: 'open-coding' })
  await vi.waitFor(() => expect(seen).toMatchObject([{ kind: 'open', mode: 'code' }]))
  browser.sidePanel.open.mockClear()
  await ask({ type: 'command', command: 'toggle-answer' })
  expect(browser.tabs.sendMessage).toHaveBeenLastCalledWith(7, 'quickassist:toggle-answer', { frameId: 0 })
  expect(browser.sidePanel.open).not.toHaveBeenCalled()
  expect(browser.runtime.onMessage.dispatch({ type: 'command', command: 'format-disk' }, sender, vi.fn())).toEqual([false])
})

it('gives a page the colours of the user, and tells it when they change', async () => {
  const setup = () => new Promise((resolve) => browser.runtime.onMessage.dispatch({ type: 'page-setup' }, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, resolve))
  expect(await setup()).toMatchObject({ theme: 'DARK' })
  browser.tabs.query.mockResolvedValue([TAB])
  await chrome.storage.session.set({ auth: { user: { ...USER, theme: 'LIGHT' } } })
  await vi.waitFor(() => expect(browser.tabs.sendMessage).toHaveBeenCalledWith(7, 'quickassist:setup-changed'))
  expect(await setup()).toMatchObject({ theme: 'LIGHT' })
})

it('answers the text of a frame on the page around it, with the title and address that the user sees', async () => {
  const place = { left: 1, right: 2, top: 3, bottom: 4 }
  const message = { type: 'frame-selection', action: 'EXPLAIN', selection: { text: 'In a frame', title: 'Advertisement', url: 'https://frame.example/' }, place }
  const frame = { id: EXTENSION_ID, tab: { ...TAB, title: 'A page' }, frameId: 4, url: 'https://frame.example/' }
  browser.runtime.onMessage.dispatch(message, frame, vi.fn())
  const selection = { text: 'In a frame', title: 'A page', url: TAB.url }
  await vi.waitFor(() => expect(browser.tabs.sendMessage).toHaveBeenLastCalledWith(7, { ...message, selection }, { frameId: 0 }))
  expect(browser.sidePanel.open).not.toHaveBeenCalled()
  browser.runtime.onMessage.dispatch({ ...message, action: 'ASK' }, frame, vi.fn())
  expect(browser.sidePanel.open).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ kind: 'selection', action: 'ASK', selection }))
})

it('lets an area be drawn for an answer on the page, without the panel', async () => {
  browser.commands.onCommand.dispatch('capture-region', TAB)
  await vi.waitFor(async () => expect(await chrome.storage.session.get('capture:7')).toEqual({ 'capture:7': 'page' }))
  browser.contextMenus.onClicked.dispatch({ menuItemId: 'capture' }, TAB)
  expect(browser.sidePanel.open).not.toHaveBeenCalled()
  expect(seen).toEqual([])
  browser.commands.onCommand.dispatch('capture-region', { ...TAB, url: 'chrome://version' })
  expect(browser.sidePanel.open).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(seen).toMatchObject([{ kind: 'problem' }]))
})

it('never takes a screenshot that the user did not start', async () => {
  const viewport = { width: 100, height: 100, ratio: 1, visual: { offsetLeft: 0, offsetTop: 0, scale: 1, width: 100, height: 100 } }
  const message = { type: 'region-selected', rect: { x: 0, y: 0, width: 50, height: 50 }, viewport }
  const reply = vi.fn()
  browser.runtime.onMessage.dispatch(message, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, reply)
  await vi.waitFor(() => expect(reply).toHaveBeenCalled())
  expect(browser.tabs.captureVisibleTab).not.toHaveBeenCalled()
})

it('brings the page script into the pages that are open already, when it is installed or updated', async () => {
  browser.tabs.query.mockResolvedValueOnce([TAB, { ...TAB, id: 8 }])
  browser.runtime.onInstalled.dispatch({ reason: 'install' })
  const script = (tabId: number) => ({ target: { tabId, allFrames: true }, files: ['content/selection.js'] })
  await vi.waitFor(() => expect(browser.scripting.executeScript).toHaveBeenCalledWith(script(8)))
  expect(browser.scripting.executeScript).toHaveBeenCalledWith(script(7))
  expect(browser.scripting.registerContentScripts).not.toHaveBeenCalled()
})

it('captures the whole page for its shortcut, with nothing to draw, and answers it on the page', async () => {
  const viewport = { width: 100, height: 100, ratio: 1, visual: { offsetLeft: 0, offsetTop: 0, scale: 1, width: 100, height: 100 } }
  const rect = { x: 0, y: 0, width: 100, height: 100 }
  browser.scripting.executeScript.mockResolvedValueOnce([{ result: { rect, viewport } }])
  browser.commands.onCommand.dispatch('capture-page', TAB)
  await vi.waitFor(() => expect(browser.tabs.captureVisibleTab).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(browser.scripting.executeScript).toHaveBeenCalledTimes(3))
  expect(browser.scripting.executeScript.mock.calls).toMatchObject([
    [{ target: { tabId: 7 } }],
    [{ target: { tabId: 7 }, files: ['content/answer.js'] }],
    [{ target: { tabId: 7 }, args: [rect, expect.any(String)] }],
  ])
  expect(await chrome.storage.session.get('capture:7')).toEqual({})
  expect(browser.sidePanel.open).not.toHaveBeenCalled()
})

it('renews the session once for several pages, and never for a web page', async () => {
  const server = new Server().on('POST /auth/refresh', () => tokens('token-2'))
  const page = { id: EXTENSION_ID, url: `chrome-extension://${EXTENSION_ID}/popup.html` }
  const ask = (sender: object) =>
    new Promise((resolve) => {
      const [answers] = browser.runtime.onMessage.dispatch({ type: 'renew-session' }, sender, resolve)
      if (!answers) resolve('refused')
    })
  expect(await ask({ id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url })).toBe('refused')
  expect(await Promise.all([ask(page), ask(page)])).toEqual([{ ok: true }, { ok: true }])
  expect(server.sent('/auth/refresh')).toHaveLength(1)
  expect(await chrome.storage.session.get('auth')).toMatchObject({ auth: { accessToken: 'token-2' } })
})

describe('an answer under the selected text', () => {
  const PLAN = { id: '11111111-0000-4000-8000-000000000001', product: 'EXTENSION', name: 'Pro', description: '', price: '499.00', is_free: false, is_recommended: true, period_days: 30, text_limit: 500, image_limit: 100, audio_minutes: 300 }
  const SELECTION = { text: 'What is a closure?', title: 'A page', url: TAB.url }
  function connect(first: object, sender: object = { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }) {
    const events: unknown[] = []
    const onMessage = event<[unknown]>()
    const onDisconnect = event<[unknown]>()
    const port = { name: 'answer', sender, onMessage, onDisconnect, postMessage: (value: unknown) => events.push(value), disconnect: vi.fn() }
    browser.runtime.onConnect.dispatch(port)
    onMessage.dispatch(first)
    return { port, events }
  }

  it('comes over the port, without a token', async () => {
    const server = (await signedInServer()).on('POST /answer/auto', () => events(...answerEvents('A function with memory.')))
    const { events: got } = connect({ type: 'selection', action: 'ANSWER', selection: SELECTION })
    await vi.waitFor(() => expect(got).toHaveLength(2))
    expect(got).toMatchObject([{ type: 'text', text: 'A function with memory.' }, { type: 'done', cut: false }])
    expect(JSON.stringify(got)).not.toContain('token')
    expect(server.sent('/answer/auto')[0]!.body).toMatchObject({ message: '', stream: true, source: { kind: 'SELECTION', text: SELECTION.text } })
  })

  it('is given for the captured picture, which is forgotten afterwards', async () => {
    const server = (await signedInServer()).on('POST /answer/image', () => events(...answerEvents('It is O(n).')))
    await chrome.storage.session.set({ 'picture:7': { dataUrl: 'data:image/png;base64,AAAA', width: 9, height: 9, name: 'Part of the page' } })
    const { events: got } = connect({ type: 'picture' })
    await vi.waitFor(() => expect(got).toMatchObject([{ type: 'text', text: 'It is O(n).' }, { type: 'done' }]))
    expect(server.sent('/answer/image')[0]!.body).toMatchObject({ action: 'QUESTION', images: [{ data: 'data:image/png;base64,AAAA' }] })
    await vi.waitFor(async () => expect(await chrome.storage.session.get('picture:7')).toEqual({}))
    const again = connect({ type: 'picture' })
    await vi.waitFor(() => expect(again.events).toMatchObject([{ type: 'error', message: 'The picture is no longer here. Capture it again.' }]))
  })

  it('says why there is none, and when signing in helps', async () => {
    const server = (await signedInServer()).on('POST /answer/code', problem(503, 'ai_no_credit', 'No credit.'))
    const { events: got } = connect({ type: 'selection', action: 'SOLVE', selection: SELECTION })
    await vi.waitFor(() => expect(got).toEqual([{ type: 'error', help: 'retry', message: 'No credit.' }]))
    expect(server.requests.at(-1)!.path).toBe('/answer/code')
    await chrome.storage.session.clear()
    await chrome.storage.local.set({ csrfToken: null })
    const signedOut = connect({ type: 'selection', action: 'EXPLAIN', selection: SELECTION })
    await vi.waitFor(() => expect(signedOut.events).toMatchObject([{ type: 'error', help: 'sign-in' }]))
  })

  it('offers the plans when the plan is used up, and only the backend says where they are', async () => {
    const server = (await signedInServer()).on('POST /answer/auto', problem(402, 'allowance_used', 'You have used all 20.'))
    const { events: got } = connect({ type: 'selection', action: 'ANSWER', selection: SELECTION })
    await vi.waitFor(() => expect(got).toEqual([{ type: 'error', help: 'plans', message: 'You have used all 20.' }]))
    const ask = (message: object) =>
      new Promise((resolve) => {
        const [answers] = browser.runtime.onMessage.dispatch(message, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, resolve)
        if (!answers) resolve('refused')
      })
    const open = (more = {}) => ask({ type: 'open-plans', url: 'https://evil.example', ...more })
    server.on('GET /public/site', json({ website_url: 'https://party.example' }))
    expect(await open()).toEqual({ ok: true })
    expect(await open({ plan: PLAN.id })).toEqual({ ok: true })
    expect(await open({ plan: '1&next=https://evil.example' })).toBe('refused')
    expect(browser.tabs.create.mock.calls).toEqual([[{ url: 'https://party.example/pricing' }], [{ url: `https://party.example/pricing?plan=${PLAN.id}` }]])
    // An older backend does not know, and another kind of address is never opened.
    for (const answer of [{ website_url: '' }, { website_url: 'javascript:alert(1)' }, { website_url: 'chrome://settings' }]) {
      server.on('GET /public/site', json(answer))
      expect(await open()).toMatchObject({ ok: false })
    }
    expect(browser.tabs.create).toHaveBeenCalledTimes(2)
  })

  it('names the paid plans of the extension, and says whether an answer is covered', async () => {
    const free = { ...PLAN, id: '22222222-0000-4000-8000-000000000000', name: 'Free', price: '0.00', is_free: true }
    const site = (change = {}, offer = {}) =>
      json({ website_url: 'https://party.example', online_payment: 'LIVE', products: [{ product: 'DESKTOP', free_for_all: false, plans: [{ ...PLAN, name: 'Windows' }] }, { product: 'EXTENSION', free_for_all: false, plans: [free, PLAN], ...offer }], ...change })
    const allowance = (used: number, source = 'FREE') => json({ product: 'EXTENSION', source, plan_name: 'Free', allowances: [{ kind: 'TEXT', used, limit: 20 }, { kind: 'IMAGE', used: 0, limit: 5 }], renews_at: null, ends_at: null })
    const server = (await signedInServer()).on('GET /account/allowance', allowance(20)).on('GET /public/site', site())
    const read = (kind: string) =>
      new Promise((resolve) => {
        const [answers] = browser.runtime.onMessage.dispatch({ type: 'read-plans', kind }, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, resolve)
        if (!answers) resolve('refused')
      })
    expect(await read('TEXT')).toEqual({
      ok: true,
      isCovered: false,
      verb: 'Buy',
      plans: [{ id: PLAN.id, name: 'Pro', price: '₹499 for 30 days', contents: '500 text answers, 100 picture answers and 5 hours of listening', isRecommended: true }],
    })
    expect(await read('IMAGE')).toMatchObject({ isCovered: true })
    expect(await read('AUDIO')).toBe('refused')
    server.on('GET /account/allowance', allowance(3, 'PAID')).on('GET /public/site', site({ online_payment: 'OFF' }, { free_for_all: true }))
    expect(await read('TEXT')).toMatchObject({ isCovered: true, verb: 'Order', plans: [] })
  })

  it('refuses strangers and frames', () => {
    const message = { type: 'selection', action: 'ANSWER', selection: SELECTION }
    for (const sender of [{ id: 'another', tab: TAB, frameId: 0 }, { id: EXTENSION_ID, tab: TAB, frameId: 2, url: TAB.url }]) {
      expect(connect(message, sender).port.disconnect).toHaveBeenCalled()
    }
  })
})

it('finishes a sign-in when the website is done, with no panel open', async () => {
  const server = new Server().on('POST /auth/browser/finish', tokens('token-5'))
  await chrome.storage.session.set({ signIn: { secret: 's', server: 'http://localhost:8200', website: 'https://party.example', until: Date.now() + 60_000 } })
  browser.tabs.onUpdated.dispatch(9, { status: 'loading' }, TAB)
  browser.tabs.onUpdated.dispatch(9, { url: 'https://party.example/connect/done' }, TAB)
  await vi.waitFor(async () => expect(await chrome.storage.session.get('auth')).toMatchObject({ auth: { accessToken: 'token-5' } }))
  expect(server.sent('/auth/browser/finish')).toHaveLength(1)
  // A web page can neither begin nor finish one.
  for (const type of ['begin-sign-in', 'finish-sign-in', 'cancel-sign-in']) {
    expect(browser.runtime.onMessage.dispatch({ type, tabId: 7 }, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, vi.fn())).toEqual([false])
  }
})
