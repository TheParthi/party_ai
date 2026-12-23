import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { restoreSession } from '@/api/session'
import type { Intent } from '@/shared/intents'
import { receiveIntents } from '~/shared/intents'
import { chromeMock, TAB } from '~/test/chrome'
import { config } from '~/test/render-panel'
import { Server, signedInServer, USER } from '~/test/server'
import { Popup } from './popup'

let seen: Intent[]
let close: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  seen = []
  receiveIntents(TAB.id!, (intent) => seen.push(intent))
  close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
})
const select = (text: string) => chromeMock().scripting.executeScript.mockResolvedValue([{ result: { text, title: 'A page', url: TAB.url } }])

it('opens the panel inside the click, then says what was asked for', async () => {
  new Server()
  select('')
  await restoreSession()
  render(<Popup />)
  expect(await screen.findByText('Select text on the page first.')).toBeInTheDocument()
  expect(screen.getByText('Not signed in')).toBeInTheDocument()
  // Chrome refuses to open the panel after an await, so this must be true without waiting.
  fireEvent.click(screen.getByRole('button', { name: /^Open the assistant/ }))
  expect(chromeMock().sidePanel.open).toHaveBeenCalledWith({ tabId: TAB.id })
  await waitFor(() => expect(close).toHaveBeenCalled())
  expect(seen).toMatchObject([{ kind: 'open', mode: 'ask' }])
})

it('offers the text that is selected on the page', async () => {
  new Server()
  select('Some words')
  await restoreSession()
  render(<Popup />)
  await screen.findByText('Some words')
  fireEvent.click(screen.getByRole('button', { name: /^Ask about selected text/ }))
  expect(chromeMock().sidePanel.open).toHaveBeenCalledOnce()
  await waitFor(() => expect(seen).toMatchObject([{ kind: 'selection', action: 'ASK', selection: { text: 'Some words' } }]))
})

it('offers to capture only when the server can read images', async () => {
  const server = (await signedInServer()).on('GET /assistant/config', config({ ready: ['GENERAL_TEXT', 'IMAGE'] }))
  select('')
  await restoreSession()
  render(<Popup />)
  expect(screen.getByText(USER.email)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Capture/ })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: /^Capture/ }))
  expect(chromeMock().runtime.sendMessage).toHaveBeenCalledWith({ type: 'command', command: 'capture-region', tabId: TAB.id })
  expect(chromeMock().sidePanel.open).not.toHaveBeenCalled()
  expect(server.sent('/assistant/config')).toHaveLength(1)
})

it('hides the panel of this tab when it is open', async () => {
  new Server()
  chromeMock().runtime.getContexts.mockResolvedValue([{ documentUrl: `chrome-extension://x/panel.html?tab=${TAB.id}` }])
  await restoreSession()
  render(<Popup />)
  fireEvent.click(await screen.findByRole('button', { name: /^Hide the assistant/ }))
  expect(await chrome.storage.session.get(`intent:${TAB.id}`)).toMatchObject({ [`intent:${TAB.id}`]: { kind: 'toggle' } })
  expect(chromeMock().sidePanel.open).not.toHaveBeenCalled()
})
