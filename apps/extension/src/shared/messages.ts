/**
 * Messages between the parts of the extension, and the checks every receiver makes.
 *
 * Content scripts run inside web pages, so what they send is treated as untrusted: the type decides which
 * sender may use it, and every field is checked.
 */
import type { Reply } from '@/platform'
import type { Rect, Viewport } from '@/shared/geometry'
import { MAX_SELECTION_CHARS, SELECTION_ACTIONS, type SelectedText, type SelectionAction } from '@/shared/intents'

export type { Reply }

export type ContentMessage =
  | { type: 'selection'; action: SelectionAction; selection: SelectedText }
  | { type: 'region-selected'; rect: Rect; viewport: Viewport }
  | { type: 'region-cancelled' }
export type PageMessage = { type: 'renew-session' } | { type: 'start-capture'; tabId: number } | { type: 'cancel-capture'; tabId: number }
export type Message = ContentMessage | PageMessage

/** The panel keeps a port with this name open while it listens. */
export const LISTENING_PORT = 'listening'

/** Sent to the area selection inside a tab. */
export const CANCEL_REGION = 'quickassist:cancel-region'

const ACTIONS: readonly string[] = SELECTION_ACTIONS
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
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
      return { type: 'region-cancelled' }
    default:
      return null
  }
}

function fromExtensionPage(value: Record<string, unknown>): PageMessage | null {
  if (value.type === 'renew-session') return { type: 'renew-session' }
  const known = value.type === 'start-capture' || value.type === 'cancel-capture'
  return known && Number.isInteger(value.tabId) ? (value as PageMessage) : null
}

/** Returns the message when this sender may send it and it is well formed. */
export function readMessage(value: unknown, sender: chrome.runtime.MessageSender): Message | null {
  if (sender.id !== chrome.runtime.id || !isObject(value)) return null
  const isOwnPage = sender.url?.startsWith(chrome.runtime.getURL('')) ?? false
  if (isOwnPage) return fromExtensionPage(value)
  // Only the top frame of a tab hosts our content scripts.
  return sender.tab?.id !== undefined && sender.frameId === 0 ? fromContentScript(value) : null
}

export const sendToBackground = (message: Message): Promise<Reply> => chrome.runtime.sendMessage(message)
