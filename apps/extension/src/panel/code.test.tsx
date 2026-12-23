import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { mainCode, suggestForCode, withoutFence } from '@/shared/code-actions'
import { chromeMock } from '~/test/chrome'
import { config, intent, renderPanel } from '~/test/render-panel'
import { answerEvents, events, json, problem, signedInServer, USER, type Server } from '~/test/server'
import { getWorkspace } from '@/panel/workspace'

const CODE = 'POST /answer/code'
const PYTHON = 'def twice(x):\n    return x + x'
const ANSWER = `It works.\n\n\`\`\`python\n${PYTHON}\n\`\`\`\n`
const field = () => screen.findByRole('textbox', { name: /Problem, code|Your question/ })
let server: Server
beforeEach(async () => {
  server = await signedInServer()
})

async function codePanel(change = {}) {
  const user = await renderPanel(server, { config: config({ ready: ['GENERAL_TEXT', 'CODING', 'IMAGE'], ...change }) })
  await user.click(await screen.findByRole('tab', { name: 'Code' }))
  await field()
  return user
}
const paste = async (text: string) => fireEvent.paste(await field(), { clipboardData: { files: [], getData: () => text } })
const sent = (path = '/answer/code') => server.sent(path).map(({ body }) => body as Record<string, unknown>)
const checked = (status: string, change = {}) => ({ code_checks: [{ language: 'python', status, line: null, is_incomplete: false, ...change }] }) as never

it('suggests what fits the text', () => {
  expect(suggestForCode('Given an array of numbers, return the two that add up to a target.', false)).toEqual(['SOLVE', 'CODE_ONLY'])
  expect(suggestForCode(PYTHON, false)[0]).toBe('EXPLAIN')
  expect(suggestForCode('SELECT name\nFROM users', false)[0]).toBe('EXPLAIN')
  expect(suggestForCode('Traceback (most recent call last):\nKeyError: 1', false)[0]).toBe('DEBUG')
  expect(suggestForCode(PYTHON, true)[0]).toBe('DEBUG')
})

it('finds the program of an answer', () => {
  expect(mainCode(`a\n\`\`\`sh\nls\n\`\`\`\n${ANSWER}`)).toBe(PYTHON)
  expect(mainCode('no code')).toBe('')
  expect(withoutFence('```java\nint a;\n```')).toBe('int a;')
  expect(withoutFence(' plain ')).toBe('plain')
})

it('solves a typed problem in the chosen language, with code that was not run', async () => {
  server.on('PATCH /auth/me', json({ ...USER, preferences: { ...USER.preferences, programming_language: 'Python' } }))
  const user = await codePanel()
  await user.click(screen.getByRole('combobox', { name: 'Programming language' }))
  await user.click(await screen.findByRole('option', { name: 'Python' }))
  await waitFor(() => expect(server.sent('/auth/me')[0]?.body).toEqual({ preferences: { programming_language: 'Python' } }))
  server.on(CODE, events(...answerEvents(ANSWER, undefined, checked('SYNTAX_OK'))))
  await user.type(await field(), 'Two sum')
  await user.click(screen.getByRole('button', { name: 'Solve' }))
  expect(await screen.findByText('Syntax checked. Not compiled or run.')).toBeVisible()
  expect(sent()[0]).toMatchObject({ action: 'SOLVE', message: 'Two sum', source: null, language: 'Python', code_only: false })
  expect(screen.getAllByText(/Solve this problem in Python\./)[0]).toBeVisible()
  expect(await field()).toHaveValue('')
})

it('attaches pasted code and works on it as material', async () => {
  const user = await codePanel()
  await paste(PYTHON)
  expect(await screen.findByRole('figure', { name: 'Text your question is about' })).toBeVisible()
  server.on('POST /answer/code/review', events(...answerEvents('Fine.')))
  await user.click(screen.getByRole('button', { name: 'Review' }))
  await screen.findByText('Fine.')
  const [body] = sent('/answer/code/review')
  expect(body).toMatchObject({ message: '', source: { kind: 'CODE', text: PYTHON }, language: null })
  expect(body).not.toHaveProperty('action')
  expect(screen.queryByRole('figure', { name: 'Text your question is about' })).toBeNull()
})

it('sends an error message together with the code', async () => {
  const user = await codePanel()
  await paste(PYTHON)
  await paste('Traceback (most recent call last):\nTypeError: bad')
  expect(await screen.findByRole('figure', { name: 'Error message' })).toBeVisible()
  server.on('POST /answer/code/debug', problem(503, 'provider_unavailable', 'No model answered.'), events(...answerEvents('Fixed.')))
  await user.click(screen.getByRole('button', { name: 'Fix' }))
  await screen.findByText('No model answered.')
  // Nothing is lost by the failure.
  expect(screen.getByRole('figure', { name: 'Error message' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: /Try again/ }))
  await screen.findByText('Fixed.')
  expect(sent('/answer/code/debug')[1]).toMatchObject({ source: { kind: 'CODE' }, error_output: 'Traceback (most recent call last):\nTypeError: bad' })
  expect(getWorkspace()).toMatchObject({ code: null, errorText: '' })
})

it('goes on with the code of the latest answer', async () => {
  const user = await codePanel()
  server.on(CODE, events(...answerEvents(ANSWER, undefined, checked('SYNTAX_ERROR', { line: 2 }))), events(...answerEvents('Faster.')))
  await user.type(await field(), 'Double a number{Enter}')
  expect(await screen.findByText('The code may have a syntax error near line 2.')).toBeVisible()
  expect(screen.getByText('Not compiled or run.')).toBeVisible()
  await user.type(await field(), 'kept')
  const next = within(screen.getByRole('group', { name: 'With this code' }))
  await user.click(next.getByRole('button', { name: 'Optimize' }))
  await screen.findByText('Faster.')
  expect(sent()[1]).toMatchObject({ action: 'OPTIMIZE', source: { kind: 'CODE', text: PYTHON } })
  expect(await field()).toHaveValue('kept')
})

it('says that code has a gap or that the answer was cut off', async () => {
  const user = await codePanel()
  const cut = { ...(checked('NOT_CHECKED', { is_incomplete: true }) as object), finish_reason: 'length' } as never
  server.on(CODE, events(...answerEvents(ANSWER, undefined, cut)))
  await user.type(await field(), 'Hm?{Enter}')
  expect(await screen.findByText(/Part of the code is missing/)).toBeVisible()
  expect(screen.getByText(/longest length allowed/)).toBeVisible()
})

const image = { dataUrl: `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n0000')}`, width: 80, height: 60, name: 'Part of the page' }
it('reads a captured problem, lets the user correct it, and solves it', async () => {
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 80, height: 60, close() {} }))
  const user = await codePanel()
  await user.click(screen.getByRole('button', { name: 'Capture' }))
  await waitFor(() => expect(chromeMock().runtime.sendMessage).toHaveBeenCalledWith({ type: 'start-capture', tabId: 7 }))
  await intent({ kind: 'capturing', capture: 7 })
  await screen.findByText('Choose an area on the page.')
  await intent({ kind: 'image', image })
  await screen.findByRole('button', { name: 'Read the text' })
  expect(server.sent('/answer/image')).toHaveLength(0)
  server.on('POST /answer/image', problem(503, 'provider_unavailable', 'Try later.'), events(...answerEvents('```\nTwo sun\n```', null)))
  await user.click(screen.getByRole('button', { name: 'Read the text' }))
  await screen.findByText('Try later.')
  await user.click(screen.getByRole('button', { name: 'Read the text' }))
  const review = await screen.findByRole('textbox', { name: 'Check what was read' })
  expect(review).toHaveValue('Two sun')
  expect(sent('/answer/image')[1]).toMatchObject({ action: 'EXTRACT_TEXT', save: false })
  await user.clear(review)
  await user.type(review, 'Two sum')
  await user.click(screen.getByRole('button', { name: 'Use this text' }))
  server.on(CODE, events(...answerEvents(ANSWER, undefined, checked('SYNTAX_OK'))))
  await user.click(await screen.findByRole('button', { name: 'Solve' }))
  await screen.findByText('Syntax checked. Not compiled or run.')
  expect(sent()[0]).toMatchObject({ action: 'SOLVE', source: { kind: 'PASTED', text: 'Two sum' }, language: 'Java' })
})

it('hides pictures when no model can read them', async () => {
  await codePanel({ ready: ['GENERAL_TEXT', 'CODING'] })
  expect(screen.queryByRole('button', { name: 'Capture' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Selection' })).toBeEnabled()
})

it('keeps what waits in the other modes', async () => {
  const user = await codePanel()
  await intent({ kind: 'selection', action: 'ASK', selection: { text: 'From a page', title: 'T', url: 'https://example.com' } })
  await user.click(screen.getByRole('tab', { name: 'Code' }))
  server.on(CODE, events(...answerEvents('Ok.')))
  await user.type(await field(), 'Hi{Enter}')
  await screen.findByText('Ok.')
  await act(async () => undefined)
  expect(getWorkspace().excerpt?.text).toBe('From a page')
})

it('sends the error message with every action, and never loses attached work to Escape', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => undefined)
  const user = await codePanel()
  await paste(PYTHON)
  await paste('Traceback (most recent call last):\nTypeError: bad')
  await screen.findByRole('figure', { name: 'Error message' })
  expect(screen.queryByRole('combobox', { name: 'Programming language' })).toBeNull()
  await user.keyboard('{Escape}')
  expect(close).not.toHaveBeenCalled()
  server.on(CODE, events(...answerEvents('Because.')))
  await user.type(await field(), 'Why?{Enter}')
  await screen.findByText('Because.')
  expect(sent()[0]).toMatchObject({ action: 'ASK', message: 'Why?', source: { kind: 'CODE' }, error_output: 'Traceback (most recent call last):\nTypeError: bad' })
  await user.keyboard('{Escape}')
  expect(close).toHaveBeenCalledOnce()
})
