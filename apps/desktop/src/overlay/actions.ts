/** What the buttons and the shortcuts of the bar do. */
import { toast } from 'sonner'
import { native, type BarIntent } from '~/native'
import type { Intent } from '@/shared/intents'
import type { AssistantConfig } from '@/shared/ready'
import type { Schema } from '@quickassist/shared-types'
import { api } from '@/api/client'
import { chat } from '@/panel/chat'
import { aboutPictures } from '@/panel/compose'
import { meeting } from '@/panel/meeting/store'
import { CONFIG, queryClient } from '@/panel/query'
import { choosePart, getWorkspace, openConversation, submit, takeIntent, update } from '@/panel/workspace'
import { getBar, openCard, openTab, setBar } from './store'

export const isBusy = () => chat.get().activity === 'waiting' || chat.get().activity === 'streaming'
export const waitingPictures = () => getWorkspace().pictures.filter(({ isSent }) => !isSent)

const isHearing = () => meeting.get().status !== 'off'

const canSee = () => {
  const config = queryClient.getQueryData<AssistantConfig>(CONFIG)
  return !config || (config.ai_enabled && config.ready.includes('IMAGE'))
}

/** The whole screen, without choosing. Beside a picture that waits, another one is wanted for the same question. */
export const capture = () => void choosePart(null, 'image', !waitingPictures().length, true)
export const captureArea = () => void choosePart(null, 'image', !waitingPictures().length)

/** Sends the captured pictures with what was typed. Without a picture there is a field to type in. */
export function send() {
  const pictures = waitingPictures()
  if (!pictures.length && isHearing()) return openCard('listen'), meeting.answerNow()
  if (!pictures.length || !canSee()) {
    openCard('answer')
    // The place for pictures says itself why there can be no answer.
    return update({ focusQuestion: true, ...(pictures.length && { mode: 'image' }) })
  }
  if (isBusy()) return
  openCard('answer')
  void submit(aboutPictures('QUESTION', pictures, getWorkspace().draft.trim()))
}

/** A captured question begins a conversation of its own, as a selected one does. An answer that is still being written ends. */
function answerCapture() {
  chat.startNew()
  send()
}

/** Set by the card that asks before listening, so that the same shortcut can answer it. */
let start: (() => void) | null = null
export function whenAskedToStart(handle: () => void) {
  start = handle
  return () => {
    if (start === handle) start = null
  }
}

/** Listening never starts at the first press: what the card asks has to be read before. */
export function listen() {
  const { card, tucked } = getBar()
  if (meeting.get().status !== 'off') return meeting.stop()
  if (card === 'listen' && !tucked && start) return start()
  openCard('listen')
}

export function pause() {
  const { status } = meeting.get()
  if (status === 'paused') meeting.resume()
  else if (status !== 'off') meeting.pause()
}

/** The part of the open card that is being read. */
function scroll(by: number) {
  const box = document.querySelector(getBar().card === 'listen' ? '[aria-label=Suggestion]' : '[aria-label=Answer] main > .overflow-y-auto')
  box?.scrollBy({ top: by * box.clientHeight * 0.35 })
}

/** Goes to the question before or after this one: of the conversation that is listened to, or of the list of conversations. */
export async function step(by: 1 | -1) {
  if (getBar().card === 'listen') {
    const { questions, current } = meeting.get()
    const to = questions[questions.findIndex(({ key }) => key === current) + by]
    return to && meeting.show(to.key)
  }
  if (isBusy()) return
  try {
    const { conversationId } = chat.get()
    // The newest comes first.
    const { items } = await api.get<Schema<'Page_ConversationOut_'>>('/conversations', { query: { limit: 50 } })
    const to = items[items.findIndex(({ id }) => id === conversationId) - by]
    if (to) openConversation(to.id)
    else toast.info(by < 0 ? 'This is the earliest answer that can be reached here.' : 'This is the latest answer.')
  } catch (error) {
    toast.error((error as Error).message)
  }
}

export function takeBarIntent(intent: BarIntent) {
  const { kind } = intent
  if (kind === 'result') return openCard(getBar().card === 'answer' && !getBar().tucked && !intent.show ? null : 'answer')
  if (kind === 'scroll') return scroll(intent.by)
  if (kind === 'step') return void step(intent.by)
  if (kind === 'listen') return listen()
  if (kind === 'pause') return pause()
  if (kind === 'send') return send()
  setBar({ tucked: !getBar().tucked })
}

/** These show their result in the card. A captured picture waits in the pill, unless the card is open already. */
const OPENS: Intent['kind'][] = ['open', 'selection', 'analyse', 'conversation', 'problem']

export function takeOutsideIntent(intent: Intent) {
  if (intent.kind === 'settings') return openTab('settings')
  if (intent.kind === 'meeting') return openCard('listen')
  const taken = takeIntent(intent)
  if (OPENS.includes(intent.kind)) openCard('answer')
  else if (intent.kind === 'image' || intent.kind === 'capturing') {
    // The menu would cover the pill that shows the picture.
    setBar({ tucked: false, ...(getBar().card === 'menu' && { card: null }) })
  }
  if (intent.kind === 'image' && intent.answer) void Promise.resolve(taken).then((added) => added && answerCapture())
}

export const hide = () => void native.hidePanel()
