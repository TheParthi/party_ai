/**
 * The open conversation. The backend owns the messages; this keeps a copy for the screen and adds the answer
 * that is being written right now.
 */
import { useSyncExternalStore } from 'react'
import type { Schema } from '@quickassist/shared-types'
import { api, ApiError } from '@/api/client'
import { getSession } from '@/api/session'
import type { AnswerDone, AnswerStart } from '@/api/events'
import { streamAnswer } from '@/api/stream'
import { asKind } from './compose'

export type ChatMessage = {
  /** Stays the same while the message is on screen, or all of it would be drawn again. */
  key: string
  author: Schema<'MessageAuthor'>
  content: string
  /** `FAILED` is only for the screen: the backend does not keep a question that got no answer. */
  status: Schema<'MessageStatus'> | 'WAITING' | 'STREAMING' | 'FAILED'
  modelName: string | null
  /** For questions: the action, and the text it was about. */
  details: Details | null
  /** Only the first part of the attached text fitted into the request. */
  isShortened: boolean
  /** The answer reached the longest length an administrator allows. */
  isCut: boolean
  /** What a parser said about the code of an answer. */
  checks: Schema<'CodeCheck'>[]
  /** Pictures of a question. */
  images: ShownImage[]
}
/** `src` while the picture is still in this panel, `id` while the server keeps it. Without both it is gone. */
export type ShownImage = { name: string; width: number; height: number; src?: string; id?: string }
type Details = Schema<'AskDetails'>
/** Answer the last question in another way than before. */
export type AnswerChange = { kind?: Schema<'QuestionKind'>; language?: string; response_style?: Schema<'ResponseStyle'> }

/** Everything needed to send a question, or to send it again. */
export type Outgoing = {
  path: string
  body: Record<string, unknown>
  /** What the user's message looks like in the conversation. */
  content: string
  details: Details | null
  images?: ShownImage[]
}

export type ChatState = {
  conversationId: string | null
  title: string | null
  messages: ChatMessage[]
  hasOlder: boolean
  /** `loading` while a stored conversation is read. */
  activity: 'idle' | 'loading' | 'waiting' | 'streaming'
  /** The share of a large request that has been sent, until all of it has. */
  upload: number | null
  /** Why the last question or the last load failed. */
  error: ApiError | null
}

export const EMPTY: ChatState = {
  conversationId: null,
  title: null,
  messages: [],
  hasOlder: false,
  activity: 'idle',
  upload: null,
  error: null,
}
const PAGE = 50
const BLANK = { content: '', modelName: null, details: null, isShortened: false, isCut: false, checks: [], images: [] }

const toMessage = (message: Schema<'MessageOut'>): ChatMessage => ({
  key: message.id,
  author: message.author,
  content: message.content,
  status: message.status,
  modelName: message.model_name,
  details: message.details,
  isShortened: false,
  isCut: false,
  checks: message.code_checks,
  images: keptImages(message.details),
})
const keptImages = (details: Details | null): ShownImage[] =>
  (details?.images ?? []).map(({ id, name, width, height, is_kept }) => ({ name, width, height, ...(is_kept && { id }) }))
const isGone = ({ src, id }: ShownImage) => !src && !id
const keepsImages = () => {
  const session = getSession()
  return session.status === 'signed-in' && session.user.preferences.keep_images
}

/** An answer about pictures needs them once more. */
export const canRegenerate = (messages: ChatMessage[]) => !messages.at(-2)?.images.some(isGone)
const asApiError = (error: unknown) =>
  error instanceof ApiError ? error : new ApiError(0, 'unknown', 'Something went wrong in Party.')

export class Chat {
  private state = EMPTY
  private listeners = new Set<() => void>()
  private running: AbortController | null = null
  private failed: Outgoing | null = null
  /** Called when the list of conversations has changed on the server. */
  onSaved: () => void = () => undefined

  get = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private set(change: Partial<ChatState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
  private get busy() {
    return this.state.activity === 'waiting' || this.state.activity === 'streaming'
  }

  startNew = () => {
    this.running?.abort()
    this.running = null
    this.failed = null
    this.set(EMPTY)
  }

  open = async (conversationId: string) => {
    this.startNew()
    const loading = (this.running = new AbortController())
    this.set({ conversationId, activity: 'loading' })
    try {
      this.show(await this.stored(conversationId, loading.signal))
    } catch (error) {
      if (!loading.signal.aborted) this.set({ activity: 'idle', error: asApiError(error) })
    }
  }

  /** An answer that was stopped is saved a moment after it says so here. Whoever opens it at once gets it then, not an error. */
  private async stored(conversationId: string, signal: AbortSignal) {
    const read = () => api.get<Schema<'ConversationDetail'>>(`/conversations/${conversationId}`, { query: { limit: PAGE }, signal })
    for (const wait of [300, 1200]) {
      try {
        return await read()
      } catch (error) {
        if (signal.aborted || !(error instanceof ApiError) || error.status !== 404) throw error
      }
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
    return read()
  }

  private show(found: Schema<'ConversationDetail'>) {
    const messages = found.messages.map(toMessage)
    this.set({ ...EMPTY, conversationId: found.id, title: found.title, messages, hasOlder: found.total_messages > messages.length })
  }

  /** The open conversation got a new name in the list. */
  renamed = (title: string) => this.set({ title })

  loadOlder = async () => {
    const { conversationId, messages } = this.state
    if (!conversationId || this.state.activity !== 'idle') return
    const query = { limit: PAGE, offset: messages.length }
    const found = await api.get<Schema<'ConversationDetail'>>(`/conversations/${conversationId}`, { query })
    if (this.state.conversationId !== conversationId) return
    const older = found.messages.map(toMessage)
    this.set({ messages: [...older, ...this.state.messages], hasOlder: found.total_messages > messages.length + older.length })
  }

  /** Resolves when the answer is complete, stopped or failed. */
  send = async (outgoing: Outgoing) => {
    if (this.busy) return
    const { content, details, images = [] } = outgoing
    const question: ChatMessage = { ...BLANK, key: crypto.randomUUID(), author: 'USER', content, details, images, status: 'COMPLETE' }
    const kept = this.state.messages.filter((message) => message.status !== 'FAILED')
    this.set({ messages: [...kept, question] })
    const done = await this.run(outgoing, question.key)
    if (done?.conversation_id && images.length && keepsImages()) await this.learnImageIds(done.conversation_id, question.key)
  }

  /** The server has kept the pictures of this question. With their ids they can be deleted here. */
  private async learnImageIds(conversationId: string, key: string) {
    const found = await api
      .get<Schema<'ConversationDetail'>>(`/conversations/${conversationId}`, { query: { limit: 2 } })
      .catch(() => null)
    const ids = keptImages(found?.messages.find((message) => message.author === 'USER')?.details ?? null)
    this.changeImages((image, index, message) => (message.key === key ? { ...image, id: ids[index]?.id } : image))
  }

  private changeImages(change: (image: ShownImage, index: number, message: ChatMessage) => ShownImage) {
    const messages = this.state.messages.map((message) =>
      message.images.length ? { ...message, images: message.images.map((image, index) => change(image, index, message)) } : message,
    )
    this.set({ messages })
  }

  /** Delete one kept picture, or all of them, from the server and from the screen. */
  deleteImage = async (id?: string) => {
    await api.delete(id ? `/images/${id}` : '/images')
    this.changeImages((image) => (image.id && (!id || image.id === id) ? { ...image, id: undefined, src: undefined } : image))
  }

  /** Send the question that failed once more. */
  retry = async () => {
    if (this.failed) await this.send(this.failed)
  }

  /** Replace the last answer. */
  regenerate = async (change: AnswerChange = {}) => {
    const { conversationId, messages } = this.state
    const last = messages.at(-1)
    if (this.busy || !conversationId || last?.author !== 'ASSISTANT' || !canRegenerate(messages)) return
    const images = (messages.at(-2)?.images ?? []).map(({ src, id, name }) => (src ? { data: src, name } : { id, name }))
    const body = { ...(images.length && { images }), ...change }
    this.set({ messages: messages.slice(0, -1) })
    const done = await this.run({ path: `/conversations/${conversationId}/regenerate`, body, content: '', details: null }, null, change)
    // The server still has the earlier answer when the new one failed.
    if (!done && this.state.messages.at(-1)?.author !== 'ASSISTANT') this.set({ messages: [...this.state.messages, last] })
  }

  /** Stop writing. What has arrived stays in the conversation. */
  stop = () => this.running?.abort()

  /** The server says what it took the question for. The message then reads as it will after a reload. */
  private understood({ kind, language }: AnswerStart, { response_style }: AnswerChange) {
    if (!kind && !language && !response_style) return
    const at = this.state.messages.findLastIndex((message) => message.author === 'USER')
    const messages = this.state.messages.map((message, index) => {
      if (index !== at || !message.details) return message
      const { language: before, response_style: length } = message.details
      const details = { ...message.details, language: language ?? before, response_style: response_style ?? length }
      return kind ? { ...message, ...asKind(kind, message.content, details) } : { ...message, details }
    })
    this.set({ messages })
  }

  private async run(outgoing: Outgoing, questionKey: string | null, change: AnswerChange = {}): Promise<AnswerDone | null> {
    const running = (this.running = new AbortController())
    this.failed = null
    const answerKey = crypto.randomUUID()
    const answer: ChatMessage = { ...BLANK, key: answerKey, author: 'ASSISTANT', status: 'WAITING' }
    this.set({ activity: 'waiting', error: null, messages: [...this.state.messages, answer] })
    const update = (change: Partial<ChatMessage>) =>
      this.set({ messages: this.state.messages.map((m) => (m.key === answerKey ? { ...m, ...change } : m)) })

    // Paint at most once a frame, however small the pieces are.
    let text = ''
    let frame = 0
    const paint = () => {
      frame = 0
      if (this.running === running) update({ content: text })
    }
    try {
      const body = { ...outgoing.body, conversation_id: this.state.conversationId }
      if (!questionKey) delete (body as Partial<typeof body>).conversation_id
      const done = await streamAnswer(outgoing.path, body, {
        signal: running.signal,
        onUpload: (share) => this.running === running && this.set({ upload: share < 1 ? share : null }),
        onStart: (start) => {
          this.set({ activity: 'streaming', upload: null, conversationId: start.conversation_id })
          update({ status: 'STREAMING', modelName: start.model })
          this.understood(start, change)
        },
        onText: (piece) => {
          text += piece
          frame ||= requestAnimationFrame(paint)
        },
      })
      cancelAnimationFrame(frame)
      if (this.running !== running) return null
      update({ content: text, status: 'COMPLETE', isShortened: done.source_shortened, isCut: done.finish_reason === 'length', checks: done.code_checks })
      this.set({ activity: 'idle', conversationId: done.conversation_id ?? this.state.conversationId })
      this.onSaved()
      return done
    } catch (error) {
      cancelAnimationFrame(frame)
      if (this.running !== running) return null // another conversation is on screen
      const stopped = running.signal.aborted
      if (text) update({ content: text, status: 'INCOMPLETE' })
      else {
        this.set({
          messages: this.state.messages
            .filter((message) => message.key !== answerKey)
            .map((message) => (message.key === questionKey ? { ...message, status: 'FAILED' } : message)),
        })
        this.failed = questionKey ? outgoing : null
      }
      this.set({ activity: 'idle', upload: null, error: stopped ? null : asApiError(error) })
      if (text) this.onSaved()
      return null
    }
  }
}

export const chat = new Chat()
export const useChat = () => useSyncExternalStore(chat.subscribe, chat.get)
