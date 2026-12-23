/** What the buttons and the shortcuts of the bar do. */
import { native, type BarIntent } from '~/native'
import type { Intent } from '@/shared/intents'
import type { AssistantConfig } from '@/shared/ready'
import { chat } from '@/panel/chat'
import { aboutPictures } from '@/panel/compose'
import { meeting } from '@/panel/meeting/store'
import { CONFIG, queryClient } from '@/panel/query'
import { choosePart, getWorkspace, submit, takeIntent, update } from '@/panel/workspace'
import { getBar, openCard, openTab, setBar } from './store'

export const isBusy = () => chat.get().activity === 'waiting' || chat.get().activity === 'streaming'
export const waitingPictures = () => getWorkspace().pictures.filter(({ isSent }) => !isSent)

const canSee = () => {
  const config = queryClient.getQueryData<AssistantConfig>(CONFIG)
  return !config || (config.ai_enabled && config.ready.includes('IMAGE'))
}

export const capture = () => void choosePart()

/** Sends the captured pictures with what was typed. Without a picture there is a field to type in. */
export function send() {
  const pictures = waitingPictures()
  if (!pictures.length || !canSee()) {
    openCard('answer')
    // The place for pictures says itself why there can be no answer.
    return update({ focusQuestion: true, ...(pictures.length && { mode: 'image' }) })
  }
  if (isBusy()) return
  openCard('answer')
  void submit(aboutPictures('QUESTION', pictures, getWorkspace().draft.trim()))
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

export function takeBarIntent({ kind }: BarIntent) {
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
  takeIntent(intent)
  if (OPENS.includes(intent.kind)) openCard('answer')
  else if (intent.kind === 'image' || intent.kind === 'capturing') {
    // The menu would cover the pill that shows the picture.
    setBar({ tucked: false, ...(getBar().card === 'menu' && { card: null }) })
  }
}

export const hide = () => void native.hidePanel()
