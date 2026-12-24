/**
 * What the panel shows and what is waiting to be sent. It lives outside React so that a shortcut or a click on the
 * page can change it, and so that an unsent question survives signing in again.
 */
import { useSyncExternalStore } from 'react'
import { platform } from '@platform'
import type { ExtraView } from '@/platform'
import { getSession, subscribeSession } from '@/api/session'
import type { CapturedImage, Intent, Mode } from '@/shared/intents'
import { chat, type AnswerChange, type Outgoing } from './chat'
import { aboutPictures, aboutSelection, type Excerpt } from './compose'
import { meeting } from './meeting/store'
import { ImageError, prepareImage, type Picture } from './images'
import type { Scan } from './scan'
import { CONVERSATIONS, imageLimits, maxContext, queryClient } from './query'

export type View = 'chat' | 'conversations' | 'models' | 'usage' | 'settings' | 'meeting' | ExtraView

type Workspace = {
  view: View
  mode: Mode
  draft: string
  excerpt: Excerpt | null
  /** For Code mode: a problem or code, and the error message that goes with it. */
  code: Excerpt | null
  errorText: string
  /** For Code mode: a picture that is being turned into text. */
  scan: Scan | null
  /** For Image mode. They stay after a question, so that the next one can be about them too. */
  pictures: Picture[]
  /** Files are being read and, where needed, made smaller. */
  preparing: boolean
  /** The capture for which the user is choosing an area right now. */
  choosing: number | null
  /** The mode that asked for the capture under way. Shortcuts and menus mean Image. */
  captureFor: 'image' | 'code'
  /** The id of the picture that the next capture replaces. */
  retaking: string | null
  /** Why something the user asked for did not happen. */
  notice: string | null
  /** The question field takes the focus and sets this back. */
  focusQuestion: boolean
}

const START: Workspace = {
  view: 'chat',
  mode: 'ask',
  draft: '',
  excerpt: null,
  code: null,
  errorText: '',
  scan: null,
  captureFor: 'image',
  pictures: [],
  preparing: false,
  choosing: null,
  retaking: null,
  notice: null,
  focusQuestion: true,
}
/** No area is being chosen any more. */
const NO_CAPTURE = { choosing: null, retaking: null, captureFor: 'image' } as const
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

const unsent = (pictures: Picture[]) => pictures.filter((picture) => !picture.isSent)

export const showChat = () => update({ view: 'chat', focusQuestion: true })

export function startNew() {
  chat.startNew()
  update({ view: 'chat', notice: null, focusQuestion: true, pictures: unsent(state.pictures) })
}

export function openConversation(id: string) {
  void chat.open(id)
  update({ view: 'chat', notice: null, focusQuestion: true, pictures: unsent(state.pictures) })
}

type Unsent = Pick<Workspace, 'draft' | 'excerpt' | 'code' | 'errorText'>
/** What a question uses up in each mode. The rest waits for the other modes. */
const USED: Record<Mode, Partial<Unsent>> = {
  ask: { draft: '' },
  text: { draft: '', excerpt: null },
  image: { draft: '' },
  code: { draft: '', code: null, errorText: '' },
}
const unsentNow = (): Unsent => ({ draft: state.draft, excerpt: state.excerpt, code: state.code, errorText: state.errorText })
const isUnchanged = (before: Unsent) => (Object.keys(before) as (keyof Unsent)[]).every((name) => state[name] === before[name])
/** What was put back into the field after the last failure, and what sending it leaves there. */
let returned: { sent: Unsent; left: Unsent } | null = null

/** Empties the field, and fills it again when there was no answer and nothing new was typed. */
async function deliver(start: () => Promise<void>, sent: Unsent, left: Unsent) {
  returned = null
  update({ ...left, notice: null, focusQuestion: true })
  await start()
  const failed = chat.get().messages.at(-1)?.status === 'FAILED'
  if (failed && isUnchanged(left)) {
    returned = { sent, left }
    update(sent)
  }
}

/** `used` is what the question takes out of the field, for an action that does not use all of it. */
export function submit(outgoing: Outgoing, used = USED[state.mode]) {
  const sent = unsentNow()
  if (outgoing.images) update({ pictures: state.pictures.map((picture) => ({ ...picture, isSent: true })) })
  return deliver(() => chat.send(outgoing), sent, { ...sent, ...used })
}

export function retry() {
  const now = unsentNow()
  return deliver(chat.retry, now, returned && isUnchanged(returned.sent) ? returned.left : now)
}

export function regenerate(change?: AnswerChange) {
  // The button that was pressed goes away with the old answer.
  update({ focusQuestion: true })
  return chat.regenerate(change)
}

/** Attaches pictures. Ones that were already asked about make room for the new ones. */
function attach(images: CapturedImage[], isCaptured: boolean) {
  const { retaking } = state
  const added = images.map((image) => ({ ...image, id: crypto.randomUUID(), isCaptured, isSent: false }))
  const at = state.pictures.findIndex((picture) => picture.id === retaking)
  if (isCaptured && at >= 0) return update({ pictures: state.pictures.toSpliced(at, 1, ...added), retaking: null, focusQuestion: true })
  const waiting = unsent(state.pictures)
  const { count } = imageLimits()
  update({
    pictures: [...waiting, ...added].slice(0, count),
    notice: waiting.length + added.length > count ? `One question can have at most ${count === 1 ? 'one picture' : `${count} pictures`}.` : null,
    focusQuestion: true,
  })
}

/** Counts the changes of person, so that a picture that takes a moment never reaches the next one. */
let person = 0

/** Files the user chose, dropped or pasted. Nothing is sent yet. */
export async function addFiles(files: Iterable<File>) {
  const owner = person
  update({ notice: null, preparing: true })
  const ready: CapturedImage[] = []
  let problem = ''
  for (const file of files) {
    try {
      ready.push(await prepareImage(file, file.name || 'Pasted picture', imageLimits().megabytes))
    } catch (error) {
      problem = error instanceof ImageError ? error.message : `“${file.name}” could not be opened.`
    }
  }
  if (owner !== person) return
  update({ preparing: false })
  if (ready.length) attach(ready, false)
  if (problem) update({ notice: problem })
}

/** A picture for Code mode, which wants the text in it. */
const startScan = (image: CapturedImage) => update({ scan: { image, status: 'waiting', text: '', problem: null } })

export async function scanFile(file: File) {
  const owner = person
  update({ notice: null })
  try {
    const image = await prepareImage(file, file.name || 'Pasted picture', imageLimits().megabytes)
    if (owner === person) startScan(image)
  } catch (error) {
    update({ notice: (error as Error).message })
  }
}

/** Says whether the picture now waits beside the question field. */
async function addCapture(image: CapturedImage, wantedBy: 'image' | 'code') {
  const owner = person
  const blob = await (await fetch(image.dataUrl)).blob()
  try {
    const ready = await prepareImage(blob, image.name, imageLimits().megabytes)
    if (owner !== person) return false
    if (wantedBy === 'code') startScan(ready)
    else attach([ready], true)
    return wantedBy === 'image'
  } catch (error) {
    update({ notice: (error as Error).message, retaking: null })
    return false
  }
}

export const removePicture = (id: string) =>
  update({ pictures: state.pictures.filter((picture) => picture.id !== id), focusQuestion: true })

/** Lets the user choose an area, for a new picture or in place of an earlier one. */
export async function choosePart(retaking: string | null = null, captureFor: 'image' | 'code' = 'image', atOnce = false, wholeScreen = false) {
  try {
    update({ notice: null, retaking, captureFor })
    await platform.capture.start(atOnce, wholeScreen)
  } catch (error) {
    update({ notice: (error as Error).message, ...NO_CAPTURE })
  }
}

export function stopChoosing() {
  const { choosing } = state
  if (choosing === null) return
  update({ ...NO_CAPTURE, focusQuestion: true })
  platform.capture.cancel(choosing)
}

/** Something the user did outside the panel. For a picture, the promise says whether it can be asked about now. */
export function takeIntent(intent: Intent): void | Promise<boolean> {
  const here = { view: 'chat', notice: null, focusQuestion: true } as const
  switch (intent.kind) {
    case 'open':
      return update({ ...here, mode: intent.mode })
    case 'settings':
      return update({ view: 'settings' })
    case 'meeting':
      return update({ view: 'meeting' })
    case 'problem':
      return update({ view: 'chat', notice: intent.message, ...NO_CAPTURE })
    case 'capturing':
      return update({ ...here, mode: state.captureFor, choosing: intent.capture })
    case 'image': {
      const added = addCapture(intent.image, state.captureFor)
      update({ ...here, mode: state.captureFor, choosing: null, captureFor: 'image' })
      return added
    }
    case 'capture-cancelled':
      return update(NO_CAPTURE)
    case 'selection': {
      const excerpt: Excerpt = { ...intent.selection, kind: 'SELECTION' }
      const isCode = intent.action === 'SOLVE' || intent.action === 'DEBUG'
      const mode = isCode ? 'code' : 'text'
      // A text that is too long is shown first, with what will be left out.
      if (intent.action === 'ASK' || excerpt.text.length > maxContext()) return update({ ...here, mode, ...(isCode ? { code: excerpt } : { excerpt }) })
      update({ ...here, mode })
      chat.startNew()
      return void chat.send(aboutSelection(intent.action, excerpt))
    }
    case 'analyse': {
      const waiting = unsent(state.pictures)
      if (!waiting.length) return update({ ...here, mode: 'image', notice: 'There is no picture to explain. Capture or choose one first.' })
      update({ ...here, mode: 'image' })
      return void submit(aboutPictures('DESCRIBE', waiting), {})
    }
    case 'stop':
      return chat.stop()
    case 'clear':
      return startNew()
    case 'conversation':
      return openConversation(intent.conversation)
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
    meeting.forget()
    queryClient.clear()
    person += 1
    update(START)
  })
}
