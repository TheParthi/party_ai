/** The connection that carries sound to the server and text back. It is made again when it breaks; the sound goes on meanwhile. */
import type { ListeningHandlers, SoundSource, SpeechEvent } from '@/platform'
import type { Schema } from '@quickassist/shared-types'
import { getAccessToken, getBackendUrl, refreshSession } from '@/api/session'

const RETRIES = 8
const LONGEST_WAIT = 15_000
/** Sound that waits to be sent. More than this means the network is too slow, and old sound is of no use. */
const MAX_WAITING_BYTES = 640_000
/**
 * Pieces of a tenth of a second, for each source, that are kept while there is no connection. Through the internet it takes a
 * second or two to make one, and what is said meanwhile counts too. The server lets 20 seconds wait, so 15 leave room.
 */
const KEPT = 150
/** Late words arrive within this many milliseconds after stopping. */
const LAST_WORDS = 8_000
const LOST = 'The connection to your server was lost. What was said so far is still here.'

type Problem = { type: 'problem' } & Schema<'SpeechProblem'>

export class SpeechSocket {
  private socket: WebSocket | null = null
  private open = false
  /** The server has listened at least once. Before that, trying again would only delay the message. */
  private wasOpen = false
  private paused = false
  private stopping = false
  private ended = false
  private failures = 0
  private renewed = false
  private timer = 0
  /** Heard while there was no connection. It goes to the server first. */
  private kept: Uint8Array<ArrayBuffer>[] = []

  constructor(
    private sources: SoundSource[],
    private handlers: ListeningHandlers,
  ) {}

  start = () => this.connect()

  private connect() {
    if (this.ended) return
    const socket = (this.socket = new WebSocket(`${getBackendUrl().replace(/^http/, 'ws')}/api/v1/speech/stream`))
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => socket.send(JSON.stringify({ token: getAccessToken(), sources: this.sources }))
    socket.onmessage = ({ data }) => this.receive(JSON.parse(data as string) as SpeechEvent | Problem)
    socket.onclose = () => this.closed()
  }

  private receive(event: SpeechEvent | Problem) {
    if (this.ended) return
    if (event.type === 'problem') return void this.refused(event)
    if (event.type === 'ready') {
      this.open = true
      this.failures = 0
      this.renewed = false
      for (const sound of this.kept.splice(0)) this.socket!.send(sound)
      if (this.paused) this.command('pause')
      if (this.stopping) this.command('stop')
    }
    this.handlers.onEvent(event)
  }

  private async refused({ code, message }: Problem) {
    // The access token lasts a few minutes, and the connection may be older.
    if ((code === 'invalid_token' || code === 'token_expired' || code === 'unauthenticated') && !this.renewed && !this.open) {
      this.renewed = true
      this.drop()
      try {
        await refreshSession()
        return this.connect()
      } catch {
        return this.end('Sign in again to go on listening.')
      }
    }
    this.end(message)
  }

  private closed() {
    if (this.ended) return
    if (this.stopping) return this.end(null)
    const before = this.open
    this.drop()
    if (!this.wasOpen) return this.end('Your server does not answer. Check that it is running and try again.')
    if (this.failures >= RETRIES) return this.end(LOST)
    if (before) this.handlers.onEvent({ type: 'interrupted' })
    this.failures += 1
    this.timer = window.setTimeout(() => this.connect(), Math.min(LONGEST_WAIT, 500 * 2 ** (this.failures - 1)))
  }

  private drop() {
    this.wasOpen ||= this.open
    this.open = false
    if (this.socket) this.socket.onclose = null
    this.socket?.close()
    this.socket = null
  }

  private end(problem: string | null) {
    if (this.ended) return
    this.ended = true
    clearTimeout(this.timer)
    this.drop()
    this.handlers.onEnd(problem)
  }

  private command(command: 'pause' | 'resume' | 'stop') {
    if (this.open) this.socket?.send(JSON.stringify({ command }))
  }

  /** `sound` begins with the position of its source. */
  send(sound: Uint8Array<ArrayBuffer>) {
    if (this.paused || this.stopping || this.ended) return
    if (this.open) {
      if (this.socket!.bufferedAmount < MAX_WAITING_BYTES) this.socket!.send(sound)
      return
    }
    this.kept.push(sound)
    if (this.kept.length > KEPT * this.sources.length) this.kept.shift()
  }
  pause() {
    this.paused = true
    this.command('pause')
  }
  resume() {
    this.paused = false
    this.command('resume')
  }
  stop() {
    if (this.stopping || this.ended) return
    this.stopping = true
    if (!this.open) return this.end(null)
    this.command('stop')
    this.timer = window.setTimeout(() => this.end(null), LAST_WORDS)
  }
  /** Something else went wrong, such as the end of the tab. */
  fail = (problem: string) => this.end(problem)
}
