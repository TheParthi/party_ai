import type { Intent } from '@/shared/intents'
import { receiveIntents } from '~/shared/intents'
import { Server, tokens } from '~/test/server'
import { chromeMock, EXTENSION_ID, TAB, type ChromeMock } from '~/test/chrome'

let browser: ChromeMock
let seen: Intent[]
beforeEach(async () => {
  browser = chromeMock()
  seen = []
  receiveIntents(TAB.windowId, (intent) => seen.push(intent))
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
  expect(browser.sidePanel.open).toHaveBeenCalledWith({ windowId: 1 })
  await vi.waitFor(() => expect(seen).toMatchObject([{ kind: 'selection', action: 'ASK', selection: { text: 'Some text' } }]))
  browser.commands.onCommand.dispatch('open-coding', TAB)
  await vi.waitFor(() => expect(seen.at(-1)).toMatchObject({ kind: 'open', mode: 'code' }))
})

it('gives every command its intent, and opens the panel only for those that show something', async () => {
  const seenAfter = async (command: string) => {
    if (/code|selection/.test(command)) select('def f(): pass')
    browser.sidePanel.open.mockClear()
    const before = seen.length
    browser.commands.onCommand.dispatch(command, TAB)
    await vi.waitFor(() => expect(seen.length).toBe(before + 1))
    return [seen.at(-1), browser.sidePanel.open.mock.calls.length] as const
  }
  expect(await seenAfter('debug-code')).toMatchObject([{ kind: 'selection', action: 'DEBUG' }, 1])
  expect(await seenAfter('answer-selection')).toMatchObject([{ kind: 'selection', action: 'ANSWER' }, 1])
  expect(await seenAfter('analyse-image')).toMatchObject([{ kind: 'analyse' }, 1])
  expect(await seenAfter('stop-answer')).toMatchObject([{ kind: 'stop' }, 0])
  expect(await seenAfter('clear-conversation')).toMatchObject([{ kind: 'clear' }, 0])
})

it('says so when nothing is selected', async () => {
  select('')
  browser.commands.onCommand.dispatch('ask-selection', TAB)
  await vi.waitFor(() => expect(seen[0]).toMatchObject({ kind: 'problem', message: expect.stringContaining('No text is selected') as string }))
})

it('uses the text from the menu on a page it cannot read', async () => {
  browser.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access'))
  browser.contextMenus.onClicked.dispatch({ menuItemId: 'EXPLAIN', selectionText: 'From the menu' }, TAB)
  await vi.waitFor(() => expect(seen[0]).toMatchObject({ kind: 'selection', action: 'EXPLAIN', selection: { text: 'From the menu' } }))
})

it('never takes a screenshot that the user did not start', async () => {
  const viewport = { width: 100, height: 100, ratio: 1, visual: { offsetLeft: 0, offsetTop: 0, scale: 1, width: 100, height: 100 } }
  const message = { type: 'region-selected', rect: { x: 0, y: 0, width: 50, height: 50 }, viewport }
  const reply = vi.fn()
  browser.runtime.onMessage.dispatch(message, { id: EXTENSION_ID, tab: TAB, frameId: 0, url: TAB.url }, reply)
  await vi.waitFor(() => expect(reply).toHaveBeenCalled())
  expect(browser.tabs.captureVisibleTab).not.toHaveBeenCalled()
})

it('shows the button on selected text only on sites the user allowed', async () => {
  const { syncSelectionButton } = await import('./selection-button')
  await syncSelectionButton()
  expect(browser.scripting.registerContentScripts).not.toHaveBeenCalled()
  browser.permissions.getAll.mockResolvedValue({ origins: ['http://localhost:8200/*', 'https://example.com/*'] })
  await syncSelectionButton()
  expect(browser.scripting.registerContentScripts).toHaveBeenCalledWith([expect.objectContaining({ matches: ['https://example.com/*'] })])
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
