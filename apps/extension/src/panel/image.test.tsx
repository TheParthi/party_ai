import { fireEvent, screen, waitFor } from '@testing-library/react'
import { typeOf } from '@/panel/images'
import { chromeMock, TAB } from '~/test/chrome'
import { config, intent, page, renderPanel } from '~/test/render-panel'
import { answerEvents, event, events, json, problem, signedInServer, USER, type Server } from '~/test/server'

const IMAGE = 'POST /answer/image'
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const file = (name = 'chart.png', bytes: Uint8Array<ArrayBuffer> = PNG) => new File([bytes], name, { type: 'image/png' })
const dataUrl = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`
const captured = { dataUrl, width: 800, height: 600, name: 'Part of the page' }
const field = () => screen.findByRole('textbox')
let server: Server

beforeEach(async () => {
  server = await signedInServer()
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 800, height: 600, close() {} }))
})

async function imagePanel(change = {}) {
  const user = await renderPanel(server, { config: config({ ready: ['GENERAL_TEXT', 'IMAGE'], ...change }) })
  await user.click(await screen.findByRole('tab', { name: 'Image' }))
  await field()
  return user
}
const choose = async (...files: File[]) => fireEvent.change(document.querySelector('input[type=file]')!, { target: { files } })

it('knows a picture by its content', () => {
  expect(typeOf(PNG)).toBe('image/png')
  expect(typeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
  expect(typeOf(new TextEncoder().encode('RIFF1234WEBP'))).toBe('image/webp')
  expect(typeOf(new TextEncoder().encode('GIF89a'))).toBeNull()
})

it('shows a chosen file and sends it only with Send', async () => {
  const user = await imagePanel()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  await choose(file())
  expect(await screen.findByText('800 × 600 pixels')).toBeVisible()
  expect(server.sent('/answer/image')).toHaveLength(0)
  server.on(IMAGE, events(...answerEvents('It rises.')))
  await user.type(await field(), 'What is the trend?{Enter}')
  expect(await screen.findByText('It rises.')).toBeVisible()
  expect(server.sent('/answer/image')[0]!.body).toMatchObject({
    action: null, message: 'What is the trend?', stream: true, images: [{ data: dataUrl, name: 'chart.png' }],
  })
  expect(screen.getByText(/Sent again with your next question/)).toBeVisible()
  expect(screen.getAllByRole('button', { name: 'View chart.png' })).toHaveLength(2)
})

it('sends a picture without words, and with an action', async () => {
  const user = await imagePanel()
  await choose(file())
  await screen.findByText('800 × 600 pixels')
  server.on(IMAGE, events(...answerEvents('A chart.')), events(...answerEvents('x = 1')))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('A chart.')
  expect(screen.getAllByText('Explain what this image shows.')[0]).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Solve the mathematics' }))
  await screen.findByText('x = 1')
  expect(server.sent('/answer/image').map(({ body }) => (body as { action: string }).action)).toEqual(['DESCRIBE', 'MATH'])
})

it('refuses other files, damaged ones and too many', async () => {
  await imagePanel({ max_images_per_message: 2 })
  await choose(file('notes.gif', new TextEncoder().encode('GIF89a')))
  expect(await screen.findByText('“notes.gif” is not a PNG, JPEG or WebP picture.')).toBeVisible()
  await choose(file('1.png'), file('2.png'), file('3.png'))
  expect(await screen.findByText('One question can have at most 2 pictures.')).toBeVisible()
  expect(screen.getAllByRole('button', { name: /^View/ })).toHaveLength(2)
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('bad')))
  await choose(file('broken.png'))
  expect(await screen.findByText('“broken.png” is damaged and could not be opened.')).toBeVisible()
})

it('takes a pasted and a dropped picture', async () => {
  await imagePanel()
  fireEvent.paste(await field(), { clipboardData: { files: [file('pasted.png')], getData: () => '' } })
  await screen.findByRole('button', { name: 'View pasted.png' })
  fireEvent.drop(await field(), { dataTransfer: { files: [file('dropped.png')], types: ['Files'] } })
  await screen.findByRole('button', { name: 'View dropped.png' })
  expect(screen.getByRole('button', { name: 'View pasted.png' })).toBeVisible()
})

it('captures, captures again in the same place, and cancels with Escape', async () => {
  const user = await imagePanel()
  await user.click(screen.getByRole('button', { name: 'Capture' }))
  expect(chromeMock().runtime.sendMessage).toHaveBeenCalledWith({ type: 'start-capture', tabId: TAB.id })
  await intent({ kind: 'capturing', capture: 7 })
  expect(await screen.findByText('Choose an area on the page.')).toBeVisible()
  await intent({ kind: 'image', image: captured })
  await screen.findByRole('button', { name: 'View Part of the page' })
  expect(screen.queryByText('Choose an area on the page.')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Capture again' }))
  await intent({ kind: 'capturing', capture: 7 })
  await intent({ kind: 'image', image: { ...captured, name: 'Second' } })
  await screen.findByRole('button', { name: 'View Second' })
  expect(screen.queryByRole('button', { name: 'View Part of the page' })).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Capture again' }))
  await intent({ kind: 'capturing', capture: 7 })
  await screen.findByText('Choose an area on the page.')
  await user.keyboard('{Escape}')
  expect(chromeMock().runtime.sendMessage).toHaveBeenCalledWith({ type: 'cancel-capture', tabId: 7 })
  expect(screen.getByRole('button', { name: 'View Second' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Remove Second' }))
  expect(screen.getByText(/From another program/)).toBeVisible()
  expect(server.sent('/answer/image')).toHaveLength(0)
})

it('keeps the picture for another try, and sends it again for a new answer', async () => {
  const user = await imagePanel()
  await choose(file())
  await screen.findByText('800 × 600 pixels')
  server.on(IMAGE, problem(503, 'provider_unavailable', 'No model answered.'), events(...answerEvents('First.')))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await user.click(await screen.findByRole('button', { name: /Try again/ }))
  await screen.findByText('First.')
  server.on('POST /conversations/7c7c7c7c-0000-4000-8000-000000000001/regenerate', events(...answerEvents('Second.')))
  await user.click(screen.getByRole('button', { name: 'Write the answer again' }))
  await screen.findByText('Second.')
  expect(server.sent('/conversations/7c7c7c7c-0000-4000-8000-000000000001/regenerate')[0]!.body).toEqual({
    images: [{ data: dataUrl, name: 'chart.png' }],
  })
})

const stored = (images: object[]) =>
  json({
    id: 'c1', title: 'Chart', created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', total_messages: 2,
    messages: [
      { id: 'm1', sequence: 1, author: 'USER', content: 'What is this?', status: 'COMPLETE', model_name: null, task_type: 'IMAGE', code_checks: [], created_at: '2026-12-01T08:00:00Z',
        details: { action: 'ASK', note: '', response_style: 'BALANCED', target_language: null, source: null, images } },
      { id: 'm2', sequence: 2, author: 'ASSISTANT', content: 'A chart.', status: 'COMPLETE', model_name: 'Small', task_type: 'IMAGE', code_checks: [], details: null, created_at: '2026-12-01T08:00:01Z' },
    ],
  }) // prettier-ignore
async function openStored(images: object[]) {
  const user = await imagePanel()
  server.on('GET /conversations', page([{ id: 'c1', title: 'Chart', created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z' }]))
  server.on('GET /conversations/c1', stored(images))
  await user.click(screen.getByRole('button', { name: 'Menu' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Conversations' }))
  await user.click(await screen.findByRole('button', { name: /^Chart/ }))
  await screen.findByText('A chart.')
  return user
}

it('says when the picture of a stored question is gone, and offers no new answer then', async () => {
  await openStored([{ id: 'i1', name: 'chart.png', width: 8, height: 8, is_kept: false }])
  expect(screen.getByText('chart.png. The picture is not kept.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Write the answer again' })).toBeNull()
})

it('shows a kept picture with the access token, and deletes it', async () => {
  server.on('GET /images/i1', new Response(PNG, { headers: { 'Content-Type': 'image/png' } })).on('DELETE /images/i1', new Response(null, { status: 204 }))
  const user = await openStored([{ id: 'i1', name: 'chart.png', width: 8, height: 8, is_kept: true }])
  await user.click(await screen.findByRole('button', { name: 'View chart.png' }))
  expect(server.sent('/images/i1')[0]!.headers.get('Authorization')).toBe('Bearer token-1')
  await user.click(await screen.findByRole('button', { name: 'Delete this picture' }))
  expect(await screen.findByText('chart.png. The picture is not kept.')).toBeInTheDocument()
})

it('drops pictures that were asked about when a new conversation starts', async () => {
  const user = await imagePanel()
  await choose(file())
  await screen.findByText('800 × 600 pixels')
  server.on(IMAGE, events(...answerEvents('A chart.')))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('A chart.')
  await waitFor(() => expect(screen.getByRole('button', { name: 'New conversation' })).toBeEnabled())
  await user.click(screen.getByRole('button', { name: 'New conversation' }))
  expect(screen.queryByRole('button', { name: /^View/ })).toBeNull()
})

it('changes in Settings whether pictures are kept', async () => {
  const user = await imagePanel()
  await user.click(screen.getByRole('button', { name: 'Menu' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Settings' }))
  server.on('PATCH /auth/me', json({ ...USER, preferences: { ...USER.preferences, keep_images: true } })).on('DELETE /images', new Response(null, { status: 204 }))
  await user.click(await screen.findByRole('switch', { name: /Keep pictures/ }))
  await waitFor(() => expect(server.sent('/auth/me')[0]?.body).toEqual({ preferences: { keep_images: true } }))
  await user.click(screen.getByRole('button', { name: 'Delete all kept pictures' }))
  await user.click(await screen.findByRole('button', { name: 'Delete all' }))
  await waitFor(() => expect(server.sent('/images')).toHaveLength(1))
})

it('draws formulas of an answer', async () => {
  const user = await imagePanel()
  await choose(file())
  await screen.findByText('800 × 600 pixels')
  server.on(IMAGE, events(event('start', { conversation_id: null, model: 'm' }), event('delta', { text: 'So $x^2 = 4$.' }), event('done', { conversation_id: null, source_shortened: false, code_checks: [], finish_reason: 'stop' })))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(document.querySelector('.answer math')).not.toBeNull())
})
