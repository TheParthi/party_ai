import { restoreSession } from '@/api/session'
import type { SpeechEvent } from '@/platform'
import { signedInServer, tokens } from '~/test/server'
import { SpeechSocket } from './socket'

class FakeSocket {
  static all: FakeSocket[] = []
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: (() => void) | null
  bufferedAmount = 0
  sent: unknown[] = []
  close = vi.fn()
  constructor(public url: string) {
    FakeSocket.all.push(this)
  }
  send = (value: unknown) => this.sent.push(typeof value === 'string' ? JSON.parse(value) : value)
  say = (event: object) => this.onmessage?.({ data: JSON.stringify(event) })
  ready = () => {
    this.onopen?.()
    this.say({ type: 'ready' })
  }
}
const latest = () => FakeSocket.all.at(-1)!
const sound = new Uint8Array([0, 1, 2])

async function listening() {
  FakeSocket.all = []
  vi.stubGlobal('WebSocket', FakeSocket)
  const server = await signedInServer()
  server.on('POST /auth/refresh', tokens('token-1'), tokens('token-2'))
  await restoreSession()
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const seen: SpeechEvent['type'][] = []
  const onEnd = vi.fn()
  const socket = new SpeechSocket(['MEETING'], { onEvent: ({ type }) => seen.push(type), onEnd })
  socket.start()
  return { socket, seen, onEnd }
}

test('the token travels in the first message, never in the address', async () => {
  const { socket } = await listening()
  expect(latest().url).toBe('ws://localhost:8200/api/v1/speech/stream')
  socket.send(sound)
  latest().ready()
  socket.send(sound)
  expect(latest().sent).toEqual([{ token: 'token-1', sources: ['MEETING'] }, sound, sound])
})

test('what is said while there is no connection goes to the server first, the newest 15 seconds of it', async () => {
  const { socket } = await listening()
  const piece = (number: number) => new Uint8Array([0, number])
  const sounds = () => latest().sent.filter((one) => one instanceof Uint8Array).map((one) => one[1])
  for (let i = 1; i <= 152; i += 1) socket.send(piece(i))
  latest().ready()
  expect(sounds()).toHaveLength(150)
  expect([sounds()[0], sounds().at(-1)]).toEqual([3, 152])
  latest().onclose?.()
  socket.send(piece(1))
  socket.pause()
  socket.send(piece(2))
  socket.resume()
  await vi.advanceTimersByTimeAsync(500)
  socket.send(piece(3))
  latest().ready()
  socket.send(piece(4))
  expect(sounds()).toEqual([1, 3, 4])
})

test('a broken connection is made again, and a pause survives it', async () => {
  const { socket, seen, onEnd } = await listening()
  latest().ready()
  socket.pause()
  latest().onclose?.()
  await vi.advanceTimersByTimeAsync(500)
  expect(FakeSocket.all).toHaveLength(2)
  latest().ready()
  expect(latest().sent.at(-1)).toEqual({ command: 'pause' })
  socket.send(sound)
  expect(latest().sent).not.toContain(sound)
  expect(seen).toEqual(['ready', 'interrupted', 'ready'])
  expect(onEnd).not.toHaveBeenCalled()
})

test('it gives up after a while, and says so', async () => {
  const { onEnd } = await listening()
  latest().ready()
  for (let i = 0; i < 9; i += 1) {
    latest().onclose?.()
    await vi.advanceTimersByTimeAsync(15_000)
  }
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('was lost'))
  expect(FakeSocket.all).toHaveLength(9)
})

test('a server that never answered is not tried again', async () => {
  const { onEnd } = await listening()
  latest().onclose?.()
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('does not answer'))
})

test('an expired token is renewed once', async () => {
  const { onEnd } = await listening()
  latest().say({ type: 'problem', code: 'token_expired', message: 'Your session has expired.' })
  await vi.advanceTimersByTimeAsync(0)
  await vi.waitFor(() => expect(FakeSocket.all).toHaveLength(2))
  latest().onopen?.()
  expect(latest().sent).toEqual([{ token: 'token-2', sources: ['MEETING'] }])
  latest().say({ type: 'problem', code: 'token_expired', message: 'Your session has expired.' })
  expect(onEnd).toHaveBeenCalledExactlyOnceWith('Your session has expired.')
})

test('what the server says ends it', async () => {
  const { seen, onEnd } = await listening()
  latest().ready()
  latest().say({ type: 'problem', code: 'replaced', message: 'You started listening somewhere else.' })
  expect(onEnd).toHaveBeenCalledExactlyOnceWith('You started listening somewhere else.')
  latest().say({ type: 'final' })
  expect(seen).toEqual(['ready'])
})

test('after stopping, the last words still arrive', async () => {
  const { socket, seen, onEnd } = await listening()
  latest().ready()
  socket.stop()
  socket.send(sound)
  expect(latest().sent.at(-1)).toEqual({ command: 'stop' })
  latest().say({ type: 'final' })
  latest().onclose?.()
  expect(seen).toEqual(['ready', 'final'])
  expect(onEnd).toHaveBeenCalledExactlyOnceWith(null)
})
