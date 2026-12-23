/**
 * The service worker. It turns clicks, shortcuts and messages into intents for the side panel, and holds no
 * state of its own because Chrome stops it whenever it is idle.
 */
import { renewSession } from '@/api/renew'
import { sendIntent, type Intent, type IntentBody, type SelectionAction } from '@/shared/intents'
import { logError } from '@/shared/log'
import { MAX_SELECTION_CHARS, readMessage, type Message, type Reply } from '@/shared/messages'
import { readSelection } from '@/shared/tabs'
import { cancelCapture, finishCapture, startCapture } from './capture'
import { createMenus, MENU_CAPTURE, MENU_OPEN } from './menus'
import { syncSelectionButton } from './selection-button'

type Tab = chrome.tabs.Tab

// Content scripts must not read the CSRF token, the access token or anything waiting for the panel.
const trusted = { accessLevel: 'TRUSTED_CONTEXTS' } as const
void chrome.storage.local.setAccessLevel(trusted).catch((error) => logError('storage access', error))
void chrome.storage.session.setAccessLevel(trusted).catch((error) => logError('storage access', error))

chrome.runtime.onInstalled.addListener(() => {
  void createMenus()
  void syncSelectionButton()
})
chrome.permissions.onAdded.addListener(() => void syncSelectionButton())
chrome.permissions.onRemoved.addListener(() => void syncSelectionButton())
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.hiddenSites || changes.backendUrl) void syncSelectionButton()
})

/** Must run before anything is awaited: Chrome opens the panel only while it handles the user's action. */
function openPanel(tab: Tab) {
  chrome.sidePanel.open({ windowId: tab.windowId }).catch((error) => logError('open panel', error))
}

async function askAboutSelection(tab: Tab, action: SelectionAction, fallback = '') {
  let intent: IntentBody
  try {
    const selection = await readSelection(tab)
    const text = selection.text || fallback.slice(0, MAX_SELECTION_CHARS)
    intent = text
      ? { kind: 'selection', action, selection: { ...selection, text } }
      : { kind: 'problem', message: 'No text is selected. Select some text on the page first.' }
  } catch (error) {
    // Protected pages still tell the menu which text was selected.
    intent = fallback
      ? { kind: 'selection', action, selection: { text: fallback.slice(0, MAX_SELECTION_CHARS), title: tab.title ?? '', url: tab.url ?? '' } }
      : { kind: 'problem', message: (error as Error).message }
  }
  await sendIntent(tab.windowId, intent)
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab?.id) return
  openPanel(tab)
  if (command === 'capture-region') void startCapture(tab)
  else if (command === 'ask-selection') void askAboutSelection(tab, 'ASK')
  else void sendIntent(tab.windowId, { kind: 'open', mode: command === 'open-coding' ? 'code' : 'ask' })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return
  openPanel(tab)
  if (info.menuItemId === MENU_CAPTURE) void startCapture(tab)
  else if (info.menuItemId === MENU_OPEN) void sendIntent(tab.windowId, { kind: 'open', mode: 'ask' })
  else void askAboutSelection(tab, info.menuItemId as SelectionAction, info.selectionText)
})

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Reply | void> {
  switch (message.type) {
    case 'selection':
      return sendIntent(sender.tab!.windowId, { kind: 'selection', action: message.action, selection: message.selection })
    case 'region-selected':
      return finishCapture(sender.tab!, message.rect, message.viewport)
    case 'region-cancelled':
      await chrome.storage.session.remove(`capture:${sender.tab!.id}`)
      return sendIntent(sender.tab!.windowId, { kind: 'capture-cancelled' })
    case 'renew-session':
      return renewSession()
    case 'start-capture':
      return startCapture(await chrome.tabs.get(message.tabId))
    case 'cancel-capture':
      return cancelCapture(message.tabId)
  }
}

chrome.runtime.onMessage.addListener((value: unknown, sender, reply: (answer: Reply) => void) => {
  const message = readMessage(value, sender)
  if (!message) return false
  if (message.type === 'selection') openPanel(sender.tab!)
  handle(message, sender).then(
    (answer) => reply(answer ?? { ok: true }),
    (error: unknown) => {
      logError(message.type, error)
      reply({ ok: false, problem: 'QuickAssist could not do that. Try again.' })
    },
  )
  return true
})

// A capture that was under way ends with its tab.
chrome.tabs.onRemoved.addListener((tabId) => void chrome.storage.session.remove(`capture:${tabId}`))

export type { Intent }
