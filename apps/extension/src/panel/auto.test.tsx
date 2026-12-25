import { screen, waitFor, within } from '@testing-library/react'
import { getWorkspace } from '@/panel/workspace'
import { chat } from '@/panel/chat'
import { config, intent, renderPanel } from '~/test/render-panel'
import { event, events, json, signedInServer, USER, type Server } from '~/test/server'

const AUTO = 'POST /answer/auto'
const CONVERSATION = '7c7c7c7c-0000-4000-8000-000000000001'
const AGAIN = `/conversations/${CONVERSATION}/regenerate`
const SELECTION = { text: 'What is a deadlock? (2 marks)', title: 'Paper', url: 'https://example.com/paper' }
let server: Server
beforeEach(async () => {
  server = await signedInServer()
})

/** An answer of the server that says what it took the question for. */
function understood(text: string, kind: string | null, language: string | null = null) {
  const about = { request_id: 'r', conversation_id: CONVERSATION, provider: 'Local', model: 'Small', kind, language }
  const done = { ...about, message_id: crypto.randomUUID(), source_shortened: false, code_checks: [], finish_reason: 'stop' }
  return events(event('start', about), event('delta', { text }), event('done', done))
}
const open = () => renderPanel(server, { config: config({ ready: ['GENERAL_TEXT', 'CODING', 'IMAGE'] }) })
const answered = (text: string) => screen.findByText(text)

it('answers a selected question, says how it was understood, and lets the user change that', async () => {
  const user = await open()
  server.on(AUTO, understood('Two short points.', 'TWO_MARK'))
  await intent({ kind: 'selection', action: 'ANSWER', selection: SELECTION })
  await answered('Two short points.')
  expect(server.sent('/answer/auto')[0]?.body).toMatchObject({ message: '', stream: true, source: { kind: 'SELECTION', text: SELECTION.text } })

  server.on(`POST ${AGAIN}`, understood('A long answer.', 'TEN_MARK'))
  await user.click(await screen.findByRole('button', { name: 'Answered as: Two marks' }))
  const menu = await screen.findByRole('menu')
  expect(within(menu).getByRole('menuitemradio', { name: 'Two marks' })).toBeChecked()
  await user.click(within(menu).getByRole('menuitemradio', { name: 'Ten marks' }))
  await answered('A long answer.')
  expect(server.sent(AGAIN)[0]?.body).toEqual({ kind: 'TEN_MARK' })
  expect(await screen.findByRole('button', { name: 'Answered as: Ten marks' })).toBeEnabled()
  expect(screen.queryByText('Two short points.')).toBeNull()
  // Its kind decides how long it is.
  expect(screen.queryByRole('button', { name: /^Length/ })).toBeNull()
})

it('shows a program in the language it was written in, and writes it in another', async () => {
  const user = await open()
  server.on(AUTO, understood('In Java.', 'PROGRAMMING', 'Java'))
  await intent({ kind: 'selection', action: 'ANSWER', selection: { ...SELECTION, text: 'Reverse a linked list' } })
  await answered('In Java.')
  expect(screen.getAllByText('Solve this problem in Java.')[0]).toBeVisible()
  server.on(`POST ${AGAIN}`, understood('In Go.', null, 'Go'))
  await user.click(await screen.findByRole('button', { name: 'Programming language: Java' }))
  await user.click(await screen.findByRole('menuitemradio', { name: 'Go' }))
  await answered('In Go.')
  expect(server.sent(AGAIN)[0]?.body).toEqual({ language: 'Go' })
  expect(await screen.findByRole('button', { name: 'Programming language: Go' })).toBeVisible()
})

it('answers what was typed under Text', async () => {
  const user = await open()
  await user.click(await screen.findByRole('tab', { name: 'Text' }))
  await user.type(await screen.findByRole('textbox', { name: 'Text or question' }), '12 * 12 = ?')
  server.on(AUTO, understood('144', 'MATH'))
  await user.click(screen.getByRole('button', { name: 'Answer' }))
  await answered('144')
  expect(server.sent('/answer/auto')[0]?.body).toMatchObject({ message: '', source: { kind: 'PASTED', text: '12 * 12 = ?' } })
  expect(getWorkspace().draft).toBe('')
})

it.each([
  ['SOLVE', '/answer/code', { action: 'SOLVE' }],
  ['DEBUG', '/answer/code/debug', { source: { kind: 'CODE' } }],
  ['REWRITE', '/answer/text/stream', { action: 'REWRITE' }],
] as const)('sends a selection to %s', async (action, path, body) => {
  await open()
  server.on(`POST ${path}`, understood('Done.', null))
  await intent({ kind: 'selection', action, selection: SELECTION })
  await answered('Done.')
  expect(server.sent(path)[0]?.body).toMatchObject(body)
})

it('stops, clears and says when there is no picture', async () => {
  await open()
  let end: () => void = () => undefined
  const begun = event('start', { request_id: 'r', conversation_id: CONVERSATION, provider: 'L', model: 'S' }) + event('delta', { text: 'Half' })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(begun))
      end = () => controller.error(new DOMException('', 'AbortError'))
    },
  })
  server.on(AUTO, new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
  await intent({ kind: 'selection', action: 'ANSWER', selection: SELECTION })
  await answered('Half')
  await intent({ kind: 'stop' })
  end()
  expect(await screen.findByText('Stopped before the end')).toBeVisible()
  await intent({ kind: 'clear' })
  await waitFor(() => expect(chat.get().messages).toHaveLength(0))
  await intent({ kind: 'analyse' })
  expect(await screen.findByRole('alert')).toHaveTextContent('There is no picture to explain.')
})

it('keeps the choices for code with the account', async () => {
  const user = await open()
  server.on('PATCH /auth/me', json(USER))
  await intent({ kind: 'settings' })
  await user.click(await screen.findByRole('switch', { name: /Use the problem's programming language/ }))
  await waitFor(() => expect(server.sent('/auth/me')[0]?.body).toEqual({ preferences: { detect_programming_language: false } }))
  await user.click(screen.getByRole('combobox', { name: 'Order of the answer' }))
  await user.click(await screen.findByRole('option', { name: 'The code first' }))
  await waitFor(() => expect(server.sent('/auth/me')[1]?.body).toEqual({ preferences: { code_order: 'CODE_FIRST' } }))
})
