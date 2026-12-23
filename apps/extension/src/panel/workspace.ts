/**
 * What the panel shows and what is waiting to be sent. It lives outside React so that a shortcut or a click on the
 * page can change it, and so that an unsent question survives signing in again.
 */
import { useSyncExternalStore } from 'react'
import { getSession, subscribeSession } from '@/api/session'
import type { CapturedImage, Intent, Mode, SelectedText } from '@/shared/intents'
import type { AssistantConfig } from '@/shared/ready'
import { chat, type Outgoing } from './chat'
import { aboutSelection } from './compose'
import { CONFIG, CONVERSATIONS, queryClient } from './query'

export type View = 'chat' | 'conversations' | 'settings'
/** For Image mode: the user is choosing an area of the page, or has chosen one. */
export type Capture = { status: 'choosing'; tabId: number } | { status: 'taken'; image: CapturedImage }

type Workspace = {
  view: View
  mode: Mode
  draft: string
  /** Text from a page or the clipboard that waits for a question. An empty title means it was pasted. */
  excerpt: SelectedText | null
  capture: Capture | null
  /** Why something the user asked for did not happen. */
  notice: string | null
  /** The question field takes the focus and sets this back. */
  focusQuestion: boolean
}

const START: Workspace = { view: 'chat', mode: 'ask', draft: '', excerpt: null, capture: null, notice: null, focusQuestion: true }
let state = START
const listeners = new Set<() => void>()

export const getWorkspace = () => state
export function update(change: Partial<Workspace>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useWorkspace = () => useSyncExternalStore(subscribe, getWorkspace)

export const showChat = () => update({ view: 'chat', focusQuestion: true })

export function startNew() {
  chat.startNew()
  update({ view: 'chat', notice: null, focusQuestion: true })
}

export function openConversation(id: string) {
  void chat.open(id)
  update({ view: 'chat', notice: null, focusQuestion: true })
}

type Unsent = Pick<Workspace, 'draft' | 'excerpt'>
const NOTHING: Unsent = { draft: '', excerpt: null }
/** What was put back into the field after the last failure. */
let returned: Unsent | null = null

/** Empties the field, and fills it again when there was no answer and nothing new was typed. */
async function deliver(start: () => Promise<void>, sent: Unsent, left: Unsent = NOTHING) {
  returned = null
  update({ ...left, notice: null, focusQuestion: true })
  await start()
  const failed = chat.get().messages.at(-1)?.status === 'FAILED'
  if (failed && state.draft === left.draft && state.excerpt === left.excerpt) {
    returned = sent
    update(sent)
  }
}

/** `left` is what stays in the field, for an action that does not use all of it. */
export function submit(outgoing: Outgoing, left?: Unsent) {
  const { draft, excerpt } = state
  return deliver(() => chat.send(outgoing), { draft, excerpt }, left)
}

export function retry() {
  const { draft, excerpt } = state
  const untouched = returned?.draft === draft && returned.excerpt === excerpt
  return deliver(chat.retry, { draft, excerpt }, untouched ? NOTHING : { draft, excerpt })
}

export function regenerate() {
  // The button that was pressed goes away with the old answer.
  update({ focusQuestion: true })
  return chat.regenerate()
}

/** Something the user did outside the panel. */
export function takeIntent(intent: Intent) {
  const here = { view: 'chat', notice: null, focusQuestion: true } as const
  switch (intent.kind) {
    case 'open':
      return update({ ...here, mode: intent.mode })
    case 'settings':
      return update({ view: 'settings' })
    case 'problem':
      return update({ view: 'chat', notice: intent.message, capture: null })
    case 'capturing':
      return update({ ...here, mode: 'image', capture: { status: 'choosing', tabId: intent.tabId } })
    case 'image':
      return update({ ...here, mode: 'image', capture: { status: 'taken', image: intent.image } })
    case 'capture-cancelled':
      return update({ capture: null })
    case 'selection': {
      const { action, selection } = intent
      if (action === 'ASK') return update({ ...here, mode: 'text', excerpt: selection })
      const outgoing = aboutSelection(action, selection)
      const limit = queryClient.getQueryData<AssistantConfig>(CONFIG)?.max_message_chars ?? Infinity
      // The field says how much too long it is.
      if (outgoing.content.length > limit) return update({ ...here, mode: 'text', excerpt: selection })
      update({ ...here, mode: 'text' })
      chat.startNew()
      void chat.send(outgoing)
    }
  }
}

/** One person's questions must never be on screen for the next one. An expired session keeps them. */
export function followSession() {
  let owner: string | null = null
  chat.onSaved = () => void queryClient.invalidateQueries({ queryKey: CONVERSATIONS })
  return subscribeSession(() => {
    const session = getSession()
    const left = session.status === 'signed-out' && session.reason !== 'expired'
    const changed = session.status === 'signed-in' && session.user.id !== owner
    if (session.status === 'signed-in') owner = session.user.id
    if (!left && !changed) return
    chat.startNew()
    queryClient.clear()
    update(START)
  })
}
