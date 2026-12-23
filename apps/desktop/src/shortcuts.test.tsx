import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { mockWindows } from '@tauri-apps/api/mocks'
import userEvent from '@testing-library/user-event'
import { followOtherPages, restoreSession } from '@/api/session'
import { followSession } from '@/panel/workspace'
import { App } from './app'
import type { Shortcut, Shortcuts } from './native'
import { readPress } from './press'
import { loadSettings } from './settings'
import { Rust } from './test/rust'

const row = (action: Shortcut['action'], keys: string | null, change: Partial<Shortcut> = {}): Shortcut => ({ action, keys, enabled: true, default: keys, warning: null, problem: null, ...change })
const LIST: Shortcuts = {
  on: true,
  actions: [row('answer', 'Ctrl+Shift+A', { warning: 'Chrome searches the open tabs with these keys.' }), row('solve', null), row('cancel', 'Esc'), row('hide', 'Ctrl+Shift+H', { problem: 'Another program already uses these keys.' })],
}

let rust: Rust
beforeEach(() => {
  rust = new Rust()
  rust.commands.shortcuts_get = () => LIST
  rust.commands.shortcuts_mode = () => LIST
  rust.commands.shortcuts_set = () => LIST
  rust.commands.shortcuts_turn = () => LIST
  rust.commands.shortcuts_check = () => ({ warning: null })
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: query.includes('min-width'), media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList,
  )
})
async function start() {
  followOtherPages()
  onTestFinished(followSession())
  await loadSettings()
  await restoreSession()
  render(<App />)
  return userEvent.setup()
}
async function view() {
  const user = await start()
  await user.click(within(await screen.findByRole('navigation', { name: 'Places' })).getByRole('button', { name: 'Shortcuts' }))
  await screen.findByText('Answer the selected question')
  return user
}

test('names combinations by their keys, not by what they type', () => {
  const press = (event: Partial<KeyboardEvent>) => readPress({ key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...event })
  expect(press({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true })).toEqual({ keys: 'Ctrl+Shift+1', isComplete: true })
  expect(press({ key: 'a', code: 'KeyQ', ctrlKey: true }).keys).toBe('Ctrl+A') // a French keyboard
  expect(press({ key: 'å', code: 'KeyA', altKey: true }).keys).toBe('Alt+A')
  expect(press({ key: ' ', code: 'Space', ctrlKey: true }).keys).toBe('Ctrl+Space')
  expect(press({ key: 'Shift', shiftKey: true, ctrlKey: true })).toEqual({ keys: 'Ctrl+Shift', isComplete: false })
  expect(press({ key: 'x', code: 'KeyX', metaKey: true }).keys).toBe('Win+X')
})

test('says which keys are missed elsewhere and which do not work', async () => {
  await view()
  expect(screen.getByText('Chrome searches the open tabs with these keys.')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Another program already uses these keys.')
})

test('records new keys, gives the old ones back meanwhile, and refuses a duplicate', async () => {
  const user = await view()
  await user.click(screen.getByRole('button', { name: /Change the keys for: Write a program.*Now none/ }))
  expect(rust.called('shortcuts_mode').at(-1)).toEqual({ recording: true, trying: false })
  const button = screen.getByRole('button', { name: /^Press the keys for: Write a program/ })
  rust.commands.shortcuts_check = () => Promise.reject('duplicate:answer')
  fireEvent.keyDown(button, { key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true })
  expect(await screen.findByText('“Answer the selected question” has these keys already.')).toBeInTheDocument()
  expect(rust.called('shortcuts_set')).toHaveLength(0)
  rust.commands.shortcuts_check = () => ({ warning: null })
  fireEvent.keyDown(button, { key: 'F8', code: 'F8' })
  await waitFor(() => expect(rust.called('shortcuts_set')).toEqual([{ action: 'solve', keys: 'F8', enabled: true }]))
  await waitFor(() => expect(rust.called('shortcuts_mode').at(-1)).toEqual({ recording: false, trying: false }))
})

test('Escape leaves the keys as they are, except for the action that may have it', async () => {
  const user = await view()
  await user.click(screen.getByRole('button', { name: /^Change the keys for: Answer/ }))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('button', { name: /^Change the keys for: Answer/ })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Shortcuts' })).toBeInTheDocument()
  expect(rust.called('shortcuts_check')).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: /^Change the keys for: Stop the answer/ }))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(rust.called('shortcuts_set')).toEqual([{ action: 'cancel', keys: 'Esc', enabled: true }]))
})

test('turns one shortcut off, and shows which ones arrive while trying', async () => {
  const user = await view()
  await user.click(screen.getByRole('switch', { name: 'Answer the selected question' }))
  expect(rust.called('shortcuts_set')).toEqual([{ action: 'answer', keys: 'Ctrl+Shift+A', enabled: false }])
  await user.click(await screen.findByRole('button', { name: 'Try the shortcuts' }))
  expect(rust.called('shortcuts_mode').at(-1)).toEqual({ recording: false, trying: true })
  await act(() => rust.emit('shortcut-tried', 'answer'))
  expect(await screen.findByText('Works')).toBeInTheDocument()
  // Leaving the page ends it.
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await waitFor(() => expect(rust.called('shortcuts_mode').at(-1)).toEqual({ recording: false, trying: false }))
})

test('the quick panel asks for what waits, can be pinned, and opens the conversation in the main window', async () => {
  mockWindows('panel')
  rust.http['GET /conversations/c1'] = () => ({ body: { id: 'c1', title: 'Deadlock', created_at: '', updated_at: '', messages: [], total_messages: 0 } })
  const user = await start()
  await waitFor(() => expect(rust.called('panel_ready')).toEqual([{ ready: true }]))
  expect(screen.queryByRole('navigation', { name: 'Places' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Open in the main window' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Keep in front of other windows' }))
  expect(rust.called('panel_pin')).toEqual([{ pinned: true }])
  await act(() => rust.emit('intent', { kind: 'conversation', conversation: 'c1' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Open in the main window' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'Open in the main window' }))
  expect(rust.called('panel_expand')).toEqual([{ conversation: 'c1' }])
})
