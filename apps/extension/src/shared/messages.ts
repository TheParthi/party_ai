/**
 * Messages between the parts of the extension, and the checks every receiver makes.
 *
 * Content scripts run inside web pages, so what they send is treated as untrusted: the type decides which
 * sender may use it, and every field is checked.
 */
import type { Reply } from '@/platform'
import type { Theme } from '@/api/theme'
import type { Rect, Viewport } from '@/shared/geometry'
import { MAX_SELECTION_CHARS, SELECTION_ACTIONS, type SelectedText, type SelectionAction } from '@/shared/intents'
import { isCommand, type Command, type KeyMap } from './commands'

export type { Reply }

export type ContentMessage =
  /** What works on this page. The reply is a `PageSetup`. */
  | { type: 'page-setup' }
  | { type: 'command'; command: Command }
  /** Bring the script that shows answers into this page. */
  | { type: 'load-answer' }
  /** Bring the script that draws formulas in them. */
  | { type: 'load-formulas' }
  | { type: 'open-conversation'; conversation: string }
  /** What can be bought, and whether the plan covers an answer again. The reply is a `PlansReply`. */
  | { type: 'read-plans'; kind: AnswerKind }
  /** Show the prices on the website in a new tab, or one plan to buy. */
  | { type: 'open-plans'; plan?: string }
  /** Answer the picture that was just captured in this tab. */
  | { type: 'picture' }
  /** Take that picture to the panel. */
  | { type: 'open-picture' }
  | { type: 'selection'; action: SelectionAction; selection: SelectedText }
  | { type: 'region-selected'; rect: Rect; viewport: Viewport }
  | { type: 'region-cancelled' }
  | FrameSelection
export type PageMessage =
  | { type: 'renew-session' }
  /** Open the website to sign in there. `tabId` is the tab of the panel. The reply is a `SignInBegun`. */
  | { type: 'begin-sign-in'; tabId: number | null }
  /** Ask whether the person has confirmed. */
  | { type: 'finish-sign-in' }
  | { type: 'cancel-sign-in' }
  | { type: 'command'; command: Command; tabId: number }
  | { type: 'start-capture'; tabId: number }
  | { type: 'cancel-capture'; tabId: number }
/** Text selected inside a frame. The answer comes on the page around it. */
export type FrameSelection = {
  type: 'frame-selection'
  action: SelectionAction
  selection: SelectedText
  /** Where the text is in its frame. Null in a frame within a frame, whose place nobody knows. */
  place: Place | null
}
export type Place = { left: number; right: number; top: number; bottom: number }
export type Message = ContentMessage | PageMessage

export type PageSetup = { ok: true; on: boolean; bar: boolean; keys: KeyMap; theme: Theme }

/** `code` is what the website shows too, so that the person knows it is their own sign-in. */
export type SignInBegun = { ok: true; code: string } | Extract<Reply, { ok: false }>

export type AnswerKind = 'TEXT' | 'IMAGE'
export type PlanOffer = { id: string; name: string; price: string; contents: string; isRecommended: boolean }
export type PlansReply = { ok: true; isCovered: boolean; verb: 'Buy' | 'Order'; plans: PlanOffer[] }

/** An answer under the selected text goes over a port with this name. The first message is a `selection` or a `picture`. */
export const ANSWER_PORT = 'answer'
export type AnswerEvent =
  | { type: 'text'; text: string }
  | { type: 'done'; conversation: string | null; cut: boolean }
  /** `help` is what the user can do about it. */
  | { type: 'error'; message: string; help: 'sign-in' | 'plans' | 'retry' }

/** Sent to the pages when the sites or the keys were changed. */
export const SETUP_CHANGED = 'quickassist:setup-changed'

/** The panel keeps a port with this name open while it listens. */
export const LISTENING_PORT = 'listening'

/** Sent to a page when the keys for its answer were pressed in the panel or in a frame. */
export const TOGGLE_ANSWER = 'quickassist:toggle-answer'
export const STOP_ANSWER = 'quickassist:stop-answer'

/** Sent to the area selection inside a tab. */
export const CANCEL_REGION = 'quickassist:cancel-region'

const ACTIONS: readonly string[] = SELECTION_ACTIONS
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)
const isText = (value: unknown, max: number) => typeof value === 'string' && value.length <= max
const areNumbers = (value: unknown, ...names: string[]) =>
  isObject(value) && names.every((name) => Number.isFinite(value[name]) && Math.abs(value[name] as number) < 1e6)

function isSelection(value: unknown): value is SelectedText {
  return (
    isObject(value) && isText(value.text, MAX_SELECTION_CHARS) && value.text !== '' && isText(value.title, 500) && isText(value.url, 2_000) &&
    (value.surrounding === undefined || isText(value.surrounding, 4_000))
  )
}

function fromContentScript(value: Record<string, unknown>): ContentMessage | null {
  switch (value.type) {
    case 'selection':
      return ACTIONS.includes(value.action as string) && isSelection(value.selection) ? (value as ContentMessage) : null
    case 'region-selected':
      return areNumbers(value.rect, 'x', 'y', 'width', 'height') &&
        areNumbers(value.viewport, 'width', 'height', 'ratio') &&
        areNumbers((value.viewport as Record<string, unknown>).visual, 'offsetLeft', 'offsetTop', 'scale', 'width', 'height')
        ? (value as ContentMessage)
        : null
    case 'region-cancelled':
    case 'page-setup':
    case 'load-answer':
    case 'load-formulas':
    case 'picture':
    case 'open-picture':
      return { type: value.type }
    case 'read-plans':
      return value.kind === 'TEXT' || value.kind === 'IMAGE' ? { type: 'read-plans', kind: value.kind } : null
    case 'open-plans':
      if (value.plan === undefined) return { type: 'open-plans' }
      return isId(value.plan) ? { type: 'open-plans', plan: value.plan } : null
    case 'command':
      return isCommand(value.command) ? { type: 'command', command: value.command } : null
    case 'open-conversation':
      return isId(value.conversation) ? { type: 'open-conversation', conversation: value.conversation } : null
    default:
      return null
  }
}

/** Frames listen for the keys, and do nothing else. */
function fromFrame(value: Record<string, unknown>): ContentMessage | null {
  if (value.type === 'page-setup' || value.type === 'command') return fromContentScript(value)
  const isPlace = value.place === null || areNumbers(value.place, 'left', 'right', 'top', 'bottom')
  return value.type === 'frame-selection' && ACTIONS.includes(value.action as string) && isSelection(value.selection) && isPlace ? (value as ContentMessage) : null
}

function fromExtensionPage(value: Record<string, unknown>): PageMessage | null {
  if (value.type === 'renew-session' || value.type === 'finish-sign-in' || value.type === 'cancel-sign-in') return { type: value.type }
  if (value.type === 'begin-sign-in') return value.tabId === null || Number.isInteger(value.tabId) ? (value as PageMessage) : null
  if (value.type === 'command') return isCommand(value.command) && Number.isInteger(value.tabId) ? (value as PageMessage) : null
  const known = value.type === 'start-capture' || value.type === 'cancel-capture'
  return known && Number.isInteger(value.tabId) ? (value as PageMessage) : null
}

/** Returns the message when this sender may send it and it is well formed. */
export function readMessage(value: unknown, sender: chrome.runtime.MessageSender): Message | null {
  if (sender.id !== chrome.runtime.id || !isObject(value)) return null
  const isOwnPage = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false
  if (isOwnPage) return fromExtensionPage(value)
  if (sender.tab?.id === undefined || sender.frameId === undefined) return null
  return sender.frameId === 0 ? fromContentScript(value) : fromFrame(value)
}

export const sendToBackground = (message: Message): Promise<Reply> => chrome.runtime.sendMessage(message)
