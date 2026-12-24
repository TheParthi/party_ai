import { restoreSession } from '@/api/session'
import { answerEvents, event, events, json, problem, signedInServer, type Server } from '~/test/server'
import { Chat } from '@/panel/chat'
import { question } from '@/panel/compose'

const ASK = 'POST /answer/text/stream'
const shown = (chat: Chat) => chat.get().messages.map(({ content, status }) => [content, status])
let server: Server
beforeEach(async () => {
  server = await signedInServer()
  await restoreSession()
})

it('streams an answer and continues the same conversation', async () => {
  const chat = new Chat()
  const [start, delta, done] = answerEvents('Hello.') as [string, string, string]
  // Network pieces do not respect the borders of events.
  server.on(ASK, events(start.slice(0, 9), start.slice(9) + delta.slice(0, 20), delta.slice(20) + done), events(...answerEvents('Again.')))
  await chat.send(question('Hi'))
  expect(shown(chat)).toEqual([['Hi', 'COMPLETE'], ['Hello.', 'COMPLETE']])
  await chat.send(question('More'))
  const sent = server.sent('/answer/text/stream').map((request) => request.body as Record<string, unknown>)
  expect(sent[0]!.conversation_id).toBeNull()
  expect(sent[1]!.conversation_id).toBe(chat.get().conversationId)
  expect(chat.get().messages).toHaveLength(4)
})

it('keeps a question that failed and sends it again', async () => {
  const chat = new Chat()
  server.on(ASK, problem(503, 'ai_unavailable', 'No model is available.'), events(...answerEvents('Now it works.')))
  await chat.send(question('Hi'))
  expect(shown(chat)).toEqual([['Hi', 'FAILED']])
  expect(chat.get().error?.message).toBe('No model is available.')
  await chat.retry()
  expect(shown(chat)).toEqual([['Hi', 'COMPLETE'], ['Now it works.', 'COMPLETE']])
  expect(chat.get().error).toBeNull()
})

it('keeps the part of an answer that arrived before it broke', async () => {
  const chat = new Chat()
  const [start, delta] = answerEvents('Half an') as [string, string]
  server.on(ASK, events(start, delta, event('error', { code: 'provider_unavailable', message: 'It stopped.', request_id: 'r' })))
  await chat.send(question('Hi'))
  expect(shown(chat)).toEqual([['Hi', 'COMPLETE'], ['Half an', 'INCOMPLETE']])
  server.on(ASK, events(start, delta))
  await chat.send(question('Hi'))
  expect(chat.get().error?.code).toBe('interrupted')
})

it('stops, and does not call that an error', async () => {
  const chat = new Chat()
  const [start, delta] = answerEvents('Long') as [string, string]
  server.on(ASK, () => {
    queueMicrotask(() => setTimeout(chat.stop, 50))
    return new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode(start + delta)) }))
  })
  // The browser ends the body when the request is aborted; the stand-in for fetch does not.
  const sending = chat.send(question('Hi'))
  await vi.waitFor(() => expect(chat.get().activity).toBe('streaming'))
  chat.startNew()
  expect(shown(chat)).toEqual([])
  void sending
})

it('replaces the last answer, and puts it back when that fails', async () => {
  const chat = new Chat()
  server.on(ASK, events(...answerEvents('First.')))
  await chat.send(question('Hi'))
  const path = `POST /conversations/${chat.get().conversationId}/regenerate`
  server.on(path, problem(503, 'ai_unavailable'), events(...answerEvents('Second.')))
  await chat.regenerate()
  expect(shown(chat)).toEqual([['Hi', 'COMPLETE'], ['First.', 'COMPLETE']])
  await chat.regenerate()
  expect(shown(chat)).toEqual([['Hi', 'COMPLETE'], ['Second.', 'COMPLETE']])
})

it('waits for a stopped answer to be saved, and says so when a conversation is really gone', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 })
  const chat = new Chat()
  const gone = problem(404, 'not_found', 'This conversation does not exist.')
  const saved = json({ id: 'c1', title: 'Stopped', total_messages: 0, messages: [] })
  server.on('GET /conversations/c1', gone, saved)
  await chat.open('c1')
  expect(chat.get()).toMatchObject({ title: 'Stopped', activity: 'idle', error: null })
  server.on('GET /conversations/c2', gone)
  await chat.open('c2')
  expect(chat.get()).toMatchObject({ activity: 'idle', error: { status: 404 } })
  expect(server.sent('/conversations/c2')).toHaveLength(3)
  vi.useRealTimers()
})

it('opens a stored conversation and its older messages', async () => {
  const chat = new Chat()
  const message = (sequence: number) => ({ id: `m${sequence}`, sequence, author: 'USER', content: `${sequence}`, status: 'COMPLETE', model_name: null })
  const detail = (...sequences: number[]) => json({ id: 'c1', title: 'Old', total_messages: 3, messages: sequences.map(message) })
  server.on('GET /conversations/c1', detail(2, 3), detail(1))
  await chat.open('c1')
  expect(chat.get()).toMatchObject({ title: 'Old', hasOlder: true, activity: 'idle' })
  await chat.loadOlder()
  expect(shown(chat).map(([content]) => content)).toEqual(['1', '2', '3'])
  expect(chat.get().hasOlder).toBe(false)
})
