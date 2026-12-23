/**
 * How the rest of the extension tells the side panel what the user asked for.
 *
 * The panel may not be open yet, so an intent waits in session storage, one per window, until the panel
 * of that window takes it. An intent is only ever created by a user's click or key press.
 */
export type Mode = 'ask' | 'text' | 'image' | 'code'

/** Chosen in the right-click menu, by shortcut or on the button beside a selection. */
export type SelectionAction = 'ASK' | 'EXPLAIN' | 'SUMMARIZE' | 'TRANSLATE'

export type SelectedText = { text: string; title: string; url: string; surrounding?: string }

export type CapturedImage = { dataUrl: string; width: number; height: number; name: string }

export type IntentBody =
  | { kind: 'open'; mode: Mode }
  | { kind: 'settings' }
  /** `ASK` attaches the text and waits for a question. The other actions are sent at once. */
  | { kind: 'selection'; action: SelectionAction; selection: SelectedText }
  /** The user is choosing an area in this tab. */
  | { kind: 'capturing'; tabId: number }
  | { kind: 'image'; image: CapturedImage }
  | { kind: 'capture-cancelled' }
  | { kind: 'problem'; message: string }

export type Intent = IntentBody & { id: string }

const key = (windowId: number) => `intent:${windowId}`

export async function sendIntent(windowId: number, body: IntentBody) {
  const intent: Intent = { ...body, id: crypto.randomUUID() }
  await chrome.storage.session.set({ [key(windowId)]: intent })
}

/** Calls `handle` for a waiting intent and for every later one. Each is handled once. */
export function receiveIntents(windowId: number, handle: (intent: Intent) => void) {
  const name = key(windowId)
  let last = ''
  const take = (intent: Intent | undefined) => {
    if (!intent || intent.id === last) return
    last = intent.id
    void chrome.storage.session.remove(name)
    handle(intent)
  }
  const listen = (changes: Record<string, chrome.storage.StorageChange>) => take(changes[name]?.newValue as Intent | undefined)
  chrome.storage.session.onChanged.addListener(listen)
  void chrome.storage.session.get(name).then((found) => take(found[name] as Intent | undefined))
  return () => chrome.storage.session.onChanged.removeListener(listen)
}
