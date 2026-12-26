/**
 * A meeting that is being listened to. The server turns sound into text and finds questions. Nothing goes to an AI
 * provider until the user asks for a suggestion, or has asked for one with every question. Nothing is stored: the
 * transcript exists only here, until it is cleared, the user signs out, or the window closes.
 */
import { useSyncExternalStore } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { platform } from '@platform'
import { ApiError } from '@/api/client'
import { streamAnswer } from '@/api/stream'
import type { Listening, SoundSource, SpeechEvent } from '@/platform'

export type Category = Schema<'QuestionCategory'>
export type Length = Schema<'ResponseStyle'>

export type Line = {
  key: string
  source: SoundSource
  text: string
  /** Seconds since the user pressed Start. */
  start: number
  isFinal: boolean
}
export type Suggestion = {
  text: string
  status: 'waiting' | 'writing' | 'complete' | 'stopped'
  model: string | null
  problem: string | null
}
export type Question = { key: string; line: string; text: string; category: Category; start: number; suggestion: Suggestion | null; seen: boolean }

export type MeetingState = {
  /** `interrupted`: the connection broke and is being made again. */
  status: 'off' | 'starting' | 'listening' | 'paused' | 'interrupted'
  sources: SoundSource[]
  /** In milliseconds, by this computer's clock. */
  startedAt: number
  lines: Line[]
  questions: Question[]
  /** The question whose suggestion is on screen. */
  current: string | null
  notes: string
  length: Length
  /** Ask for a suggestion as soon as a question is heard. Each one is a paid request. */
  auto: boolean
  problem: string | null
  /** Seconds of sound the server left out because it was too slow. */
  leftOut: number
}

const EMPTY: MeetingState = {
  status: 'off',
  sources: [],
  startedAt: 0,
  lines: [],
  questions: [],
  current: null,
  notes: '',
  length: 'CONCISE',
  auto: false,
  problem: null,
  leftOut: 0,
}
/** Hours of talk. The oldest lines go first. */
const MAX_LINES = 3_000
const MAX_QUESTIONS = 200
/** Lines before the question that go with it. The server takes the newest that fit. */
const CONTEXT_LINES = 60

const asMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

export class Meeting {
  private state = EMPTY
  private listeners = new Set<() => void>()
  private listening: Listening | null = null
  /** Changes with every start and stop, so that late events of an earlier one are dropped. */
  private turn = 0
  /** Seconds between the user's start and that of the current connection, whose times begin at zero. */
  private offset = 0
  private connection = 0
  private writing: AbortController | null = null
  /** Questions to be answered by themselves, one after the other. */
  private queue: string[] = []
  /** Changes when an undo would bring back what belongs to another meeting or person. */
  private era = 0

  get = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private set(change: Partial<MeetingState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }

  change = (change: Partial<Pick<MeetingState, 'notes' | 'length' | 'auto'>>) => this.set(change)

  show = (key: string) => this.set({ current: key, questions: this.state.questions.map((one) => (one.key === key ? { ...one, seen: true } : one)) })

  /** Must be called from the click itself: a browser asks for permission only then. */
  start = async (sources: SoundSource[]) => {
    if (this.state.status !== 'off') return
    const turn = ++this.turn
    this.era += 1
    this.set({ status: 'starting', sources, problem: null, leftOut: 0 })
    try {
      const listening = await platform.listener!.start(sources, {
        onEvent: (event) => turn === this.turn && this.receive(event),
        onEnd: (problem) => turn === this.turn && this.ended(problem),
      })
      // Stopped, or signed out, while Chrome was asking.
      if (turn !== this.turn) return listening.stop()
      if (this.isOff) return
      this.listening = listening
    } catch (error) {
      if (turn === this.turn) this.ended(asMessage(error))
    }
  }
  private get isOff() {
    return this.state.status === 'off'
  }

  private ended(problem: string | null) {
    this.listening = null
    // What was half heard is all there will be.
    this.set({ status: 'off', problem, lines: this.state.lines.map((line) => (line.isFinal ? line : { ...line, isFinal: true })) })
  }

  pause = () => {
    // Also while the connection is away: the platform keeps it in mind.
    if (this.state.status !== 'listening' && this.state.status !== 'interrupted') return
    this.listening?.pause()
    this.set({ status: 'paused' })
  }
  resume = () => {
    if (this.state.status !== 'paused') return
    this.listening?.resume()
    this.set({ status: 'listening' })
  }
  /** The sound ends at once. Words that were still being recognized may follow. */
  stop = () => {
    this.queue = []
    const { listening } = this
    if (!listening) {
      this.turn += 1
      return this.ended(null)
    }
    this.listening = null
    this.set({ status: 'off' })
    listening.stop()
  }

  dismiss = () => this.set({ problem: null })

  /** Forget what was said. Listening goes on. Gives a way back, because nothing else has a copy. */
  clear = () => {
    const { lines, questions, current, leftOut } = this.state
    const { era } = this
    this.writing?.abort()
    this.writing = null
    this.queue = []
    this.set({ lines: [], questions: [], current: null, problem: null, leftOut: 0 })
    return () => {
      if (era !== this.era) return
      const broken = questions.map((one) =>
        one.suggestion?.status === 'waiting' || one.suggestion?.status === 'writing' ? { ...one, suggestion: { ...one.suggestion, status: 'stopped' as const } } : one,
      )
      this.set({
        lines: [...lines.map((line) => ({ ...line, isFinal: true })), ...this.state.lines],
        questions: [...broken, ...this.state.questions],
        current: current ?? this.state.current,
        leftOut: leftOut + this.state.leftOut,
      })
    }
  }

  /** The next person must not see any of it. */
  forget = () => {
    if (!this.isOff) this.stop()
    this.turn += 1
    this.era += 1
    this.queue = []
    this.writing?.abort()
    this.writing = null
    this.set(EMPTY)
  }

  private receive(event: SpeechEvent) {
    switch (event.type) {
      case 'ready': {
        this.connection += 1
        const now = Date.now()
        const isFirst = this.state.status === 'starting' && !this.state.lines.length
        const startedAt = isFirst ? now : this.state.startedAt
        this.offset = (now - startedAt) / 1000
        // Paused while the connection was away.
        return this.set({ startedAt, ...(this.state.status !== 'paused' && !this.isOff && { status: 'listening' }) })
      }
      case 'interrupted':
        return this.set({ ...(this.state.status === 'listening' && { status: 'interrupted' }), lines: this.state.lines.filter(({ isFinal }) => isFinal) })
      case 'behind':
        return this.set({ leftOut: this.state.leftOut + event.seconds })
      case 'partial':
      case 'final':
        return this.heard(event)
      case 'question':
        return this.asked(event)
    }
  }
  private keyOf = ({ source, number }: { source: SoundSource; number: number }) => `${this.connection}.${source}.${number}`

  private heard(event: Schema<'SpeechText'>) {
    const key = this.keyOf(event)
    const lines = this.state.lines.filter((line) => line.key !== key)
    if (event.text) {
      const line = { key, source: event.source, text: event.text, start: event.start + this.offset, isFinal: event.type === 'final' }
      // Two sources can be recognized out of order.
      const at = lines.findLastIndex((other) => other.start <= line.start) + 1
      lines.splice(at, 0, line)
    }
    this.set({ lines: lines.slice(-MAX_LINES) })
  }

  private asked(event: Schema<'SpeechQuestion'>) {
    const line = this.keyOf(event)
    const position = this.state.questions.filter((question) => question.line === line).length
    const question = { key: `${line}.${position}`, line, text: event.text, category: event.category, start: event.start + this.offset, suggestion: null, seen: false }
    this.set({ questions: [...this.state.questions, question].slice(-MAX_QUESTIONS) })
    // Never in place of one whose answer is still being written, or whose button the user is about to press.
    if (!this.state.current || (this.state.auto && !this.writing)) this.show(question.key)
    if (this.state.auto && !this.isOff) this.queue.push(question.key)
    this.next()
  }

  private next() {
    if (this.writing) return
    const key = this.queue.shift()
    if (key) void this.suggest(key)
  }

  /** Something that was not recognized as a question, or only part of one, can be chosen as well. */
  choose = (line: Line) => {
    const known = this.state.questions.findLast((question) => question.line === line.key)
    if (known) return this.show(known.key)
    const question: Question = { key: line.key, line: line.key, text: line.text, category: 'GENERAL', start: line.start, suggestion: null, seen: true }
    this.set({ questions: [...this.state.questions, question].slice(-MAX_QUESTIONS), current: question.key })
  }

  /** Answers what the others said last, also when it was not recognized as a question. */
  answerNow = () => {
    const { lines, sources } = this.state
    const line = lines.findLast(({ source }) => source === 'MEETING' || !sources.includes('MEETING'))
    if (!line) return
    this.choose(line)
    const question = this.state.questions.find(({ key }) => key === this.state.current)
    if (question && !question.suggestion) void this.suggest(question.key)
  }

  /** Asks for an answer to one question, or for another one. */
  suggest = async (key: string) => {
    const question = this.state.questions.find((one) => one.key === key)
    if (!question) return
    this.queue = this.queue.filter((one) => one !== key)
    this.writing?.abort()
    const writing = (this.writing = new AbortController())
    const update = (change: Partial<Suggestion>) =>
      this.set({
        questions: this.state.questions.map((one) => (one.key === key && one.suggestion ? { ...one, suggestion: { ...one.suggestion, ...change } } : one)),
      })
    // The one before stays until there are new words: the user may be in the middle of saying it.
    const previous = question.suggestion?.text ? question.suggestion : null
    const fresh: Suggestion = { text: previous?.text ?? '', status: 'waiting', model: previous?.model ?? null, problem: null }
    this.set({ questions: this.state.questions.map((one) => (one.key === key ? { ...one, suggestion: fresh } : one)) })
    // "I have a table of employees. How do I find the highest salary?" is one line, and only its end is the question.
    const isOnlyTheQuestion = (line: Line) => line.key === question.line && line.text === question.text
    const before = this.state.lines.filter((line) => line.isFinal && line.start <= question.start && !isOnlyTheQuestion(line))
    const body: Schema<'MeetingQuestion'> = {
      question: question.text.slice(0, 2_000),
      category: question.category,
      transcript: before.slice(-CONTEXT_LINES).map(({ source, text }) => ({ source, text: text.slice(0, 4_000) })),
      notes: this.state.notes.trim(),
      response_style: this.state.length,
      stream: true,
    }
    let text = ''
    let frame = 0
    const paint = () => {
      frame = 0
      if (!writing.signal.aborted) update({ text, status: 'writing' })
    }
    try {
      await streamAnswer('/answer/meeting', body, {
        signal: writing.signal,
        onStart: ({ model }) => update({ model }),
        onText: (piece) => {
          text += piece
          frame ||= requestAnimationFrame(paint)
        },
      })
      update({ text, status: 'complete' })
    } catch (error) {
      const stopped = writing.signal.aborted
      const problem = stopped ? null : error instanceof ApiError ? error.message : 'Something went wrong in Party.'
      update(text || !previous ? { text, status: 'stopped', problem } : { ...previous, problem })
    } finally {
      cancelAnimationFrame(frame)
      if (this.writing === writing) {
        this.writing = null
        this.next()
      }
    }
  }

  stopWriting = () => this.writing?.abort()
}

export const meeting = new Meeting()
export const useMeeting = () => useSyncExternalStore(meeting.subscribe, meeting.get)
