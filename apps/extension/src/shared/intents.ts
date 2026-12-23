/**
 * The way of an intent to the side panel. The panel may not be open yet, so an intent waits in session storage, one per
 * tab, until the panel of that tab takes it.
 */
import type { Intent, IntentBody } from '@/shared/intents'

/** `toggle` hides a panel that is open. One that Chrome has just opened for it stays. */
export type PanelIntent = IntentBody | { kind: 'toggle' }
type Waiting = PanelIntent & { id: string }
/** Milliseconds after its start in which a panel counts as just opened. */
const JUST_OPENED = 1_500

const key = (tabId: number) => `intent:${tabId}`

export const forgetIntent = (tabId: number) => chrome.storage.session.remove(key(tabId))

export async function sendIntent(tabId: number, body: PanelIntent) {
  const intent: Waiting = { ...body, id: crypto.randomUUID() }
  await chrome.storage.session.set({ [key(tabId)]: intent })
}

/** Calls `handle` for a waiting intent and for every later one. Each is handled once. */
export function receiveIntents(tabId: number, handle: (intent: Intent) => void) {
  const name = key(tabId)
  let last = ''
  const started = performance.now()
  const take = (intent: Waiting | undefined) => {
    if (!intent || intent.id === last) return
    last = intent.id
    void chrome.storage.session.remove(name)
    if (intent.kind !== 'toggle') handle(intent)
    else if (performance.now() - started > JUST_OPENED) window.close()
  }
  const listen = (changes: Record<string, chrome.storage.StorageChange>) => take(changes[name]?.newValue as Waiting | undefined)
  chrome.storage.session.onChanged.addListener(listen)
  void chrome.storage.session.get(name).then((found) => take(found[name] as Waiting | undefined))
  return () => chrome.storage.session.onChanged.removeListener(listen)
}
