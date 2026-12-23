/**
 * The way of an intent to the side panel. The panel may not be open yet, so an intent waits in session storage, one per
 * window, until the panel of that window takes it.
 */
import type { Intent, IntentBody } from '@/shared/intents'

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
