/**
 * The service worker. It turns clicks, shortcuts and messages into intents for the side panel, and holds no
 * state of its own because Chrome stops it whenever it is idle.
 */
import { renewSession } from '~/api/tokens'
import type { Auth } from '@/platform'
import { MAX_SELECTION_CHARS, type IntentBody, type SelectionAction } from '@/shared/intents'
import { logError } from '@/shared/log'
import { forgetIntent, sendIntent, type PanelIntent } from '~/shared/intents'
import { isCommand, ON_SELECTION, readKeys, type Command } from '~/shared/commands'
import { ANSWER_PORT, readMessage, STOP_ANSWER, TOGGLE_ANSWER, type FrameSelection, type Message, type PageSetup, type PlansReply, type Reply, type SignInBegun } from '~/shared/messages'
import { openPanel } from '~/shared/panel'
import { getAuth, getLocal } from '~/shared/storage'
import { accessProblem, isProtected, readSelection } from '~/shared/tabs'
import { answerOverPort } from './answer'
import { cancelCapture, captureWholePage, finishCapture, startCapture, startCaptureInPage } from './capture'
import { showListening } from './listening'
import { createMenus, MENU_CAPTURE, SELECTION_MENU } from './menus'
import { findPicture, forgetPicture } from './picture'
import { openPlans, readPlans } from './plans'
import { isOnFor, reachOpenPages, tellPages } from './selection-button'
import { beginSignIn, cancelSignIn, finishSignIn, watchForSignIn } from './sign-in'

type Tab = chrome.tabs.Tab

// Content scripts must not read the CSRF token, the access token or anything waiting for the panel.
const trusted = { accessLevel: 'TRUSTED_CONTEXTS' } as const
void chrome.storage.local.setAccessLevel(trusted).catch((error) => logError('storage access', error))
void chrome.storage.session.setAccessLevel(trusted).catch((error) => logError('storage access', error))

chrome.runtime.onInstalled.addListener(() => {
  void createMenus()
  void reachOpenPages()
})
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.pagesOn || changes.hiddenSites || changes.keys || changes.showBar) void tellPages()
})
const themeIn = (auth: unknown) => (auth as Auth | null | undefined)?.user.theme
chrome.storage.session.onChanged.addListener(({ auth }) => {
  if (auth && themeIn(auth.oldValue) !== themeIn(auth.newValue)) void tellPages()
})

function showPanel(tab: Tab) {
  openPanel(tab.id!).catch((error) => logError('open panel', error))
}

/** Attaches the selected text in the panel, where the user types the question. */
async function askAboutSelection(tab: Tab, fallback = '') {
  let intent: IntentBody
  try {
    const selection = await readSelection(tab)
    const text = selection.text || fallback.slice(0, MAX_SELECTION_CHARS)
    intent = text
      ? { kind: 'selection', action: 'ASK', selection: { ...selection, text } }
      : { kind: 'problem', message: 'No text is selected. Select some text on the page first.' }
  } catch (error) {
    // Protected pages still tell the menu which text was selected.
    intent = fallback ? fromMenu(tab, 'ASK', fallback) : { kind: 'problem', message: (error as Error).message }
  }
  await sendIntent(tab.id!, intent)
}
const fromMenu = (tab: Tab, action: SelectionAction, text: string): IntentBody => ({
  kind: 'selection',
  action,
  selection: { text: text.slice(0, MAX_SELECTION_CHARS), title: tab.title ?? '', url: tab.url ?? '' },
})

/** Runs in the page, after content/selection.js. */
const answerInPage = (action: SelectionAction, text: string) =>
  (globalThis as { quickassistRun?: (action: SelectionAction, text: string) => void }).quickassistRun?.(action, text)

/** Shows the answer under the selected text. Where Chrome lets no script in, the panel shows it. */
function answerSelection(tab: Tab, action: SelectionAction, fallback = '') {
  const inPanel = () => {
    showPanel(tab)
    const intent: IntentBody = fallback ? fromMenu(tab, action, fallback) : { kind: 'problem', message: accessProblem(tab.url).message }
    return sendIntent(tab.id!, intent)
  }
  if (isProtected(tab.url)) return void inPanel()
  const target = { tabId: tab.id! }
  chrome.scripting
    .executeScript({ target, files: ['content/selection.js'] })
    .then(() => chrome.scripting.executeScript({ target, func: answerInPage, args: [action, fallback.slice(0, MAX_SELECTION_CHARS)] }))
    .catch(inPanel)
}

/** The answer to a drawn area, or to the whole visible page, comes on the page. Where Chrome lets no script in, the panel says so. */
function captureInPage(tab: Tab, whole = false) {
  const inPanel = () => {
    showPanel(tab)
    void sendIntent(tab.id!, { kind: 'problem', message: accessProblem(tab.url).message })
  }
  if (isProtected(tab.url)) inPanel()
  else (whole ? captureWholePage(tab) : startCaptureInPage(tab)).catch(inPanel)
}

const INTENTS: Partial<Record<Command, PanelIntent>> = {
  'open-assistant': { kind: 'open', mode: 'ask' },
  'open-coding': { kind: 'open', mode: 'code' },
  'analyse-image': { kind: 'analyse' },
  'toggle-panel': { kind: 'toggle' },
  'stop-answer': { kind: 'stop' },
  'clear-conversation': { kind: 'clear' },
}
/** These have nothing to do when the panel is closed. */
const WITHOUT_OPENING: readonly string[] = ['stop-answer', 'clear-conversation'] satisfies Command[]

/** The page itself, not the frames in it. */
const tellPage = (tab: Tab, message: string | FrameSelection) => void chrome.tabs.sendMessage(tab.id!, message, { frameId: 0 }).catch(() => undefined)

function run(command: Command, tab: Tab) {
  const action = ON_SELECTION[command]
  if (action) return answerSelection(tab, action)
  if (command === 'capture-region' || command === 'capture-page') return captureInPage(tab, command === 'capture-page')
  if (command === 'toggle-answer') return tellPage(tab, TOGGLE_ANSWER)
  // Wherever it is written: on the page, or in the panel below.
  if (command === 'stop-answer') tellPage(tab, STOP_ANSWER)
  if (!WITHOUT_OPENING.includes(command)) showPanel(tab)
  const intent = INTENTS[command]
  if (command === 'ask-selection') void askAboutSelection(tab)
  else if (intent) void sendIntent(tab.id!, intent)
}

chrome.commands.onCommand.addListener((name, tab) => {
  if (tab?.id && isCommand(name)) run(name, tab)
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return
  const action = SELECTION_MENU.find(({ id }) => id === info.menuItemId)?.id
  if (action && action !== 'ASK') return answerSelection(tab, action, info.selectionText)
  if (info.menuItemId === MENU_CAPTURE) return captureInPage(tab)
  showPanel(tab)
  if (action) void askAboutSelection(tab, info.selectionText)
  else void sendIntent(tab.id, { kind: 'open', mode: 'ask' })
})

type Answer = Reply | PageSetup | PlansReply | SignInBegun

async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<Answer | void> {
  const tab = sender.tab!
  switch (message.type) {
    case 'page-setup':
      return {
        ok: true,
        // A frame goes with the page around it.
        on: await isOnFor(tab.url ?? sender.url),
        bar: (await getLocal()).showBar,
        keys: await readKeys(),
        theme: themeIn(await getAuth()) ?? 'DARK',
      }
    case 'load-answer':
      return void (await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['content/answer.js'] }))
    case 'load-formulas':
      return void (await chrome.scripting.executeScript({ target: { tabId: tab.id! }, files: ['content/formulas.js'] }))
    case 'selection':
      return sendIntent(tab.id!, { kind: 'selection', action: message.action, selection: message.selection })
    case 'frame-selection': {
      // A frame has a title and an address that nobody sees.
      const selection = { ...message.selection, title: tab.title?.slice(0, 500) ?? '', url: tab.url?.slice(0, 2_000) ?? '' }
      if (message.action === 'ASK') return sendIntent(tab.id!, { kind: 'selection', action: 'ASK', selection })
      return tellPage(tab, { ...message, selection })
    }
    case 'open-picture': {
      const image = await findPicture(tab.id!)
      await forgetPicture(tab.id!)
      return image && sendIntent(tab.id!, { kind: 'image', image })
    }
    case 'picture':
      // Only over a port, see answer.ts.
      return
    case 'open-conversation':
      return sendIntent(tab.id!, { kind: 'conversation', conversation: message.conversation })
    case 'open-plans':
      return openPlans(message.plan)
    case 'read-plans':
      return readPlans(message.kind)
    case 'command':
      // From a page it has run already, see below.
      if ('tabId' in message) run(message.command, await chrome.tabs.get(message.tabId))
      return
    case 'region-selected':
      return finishCapture(tab, message.rect, message.viewport)
    case 'region-cancelled':
      await cancelCapture(tab.id!)
      return sendIntent(tab.id!, { kind: 'capture-cancelled' })
    case 'renew-session':
      return renewSession()
    case 'begin-sign-in':
      return beginSignIn(message.tabId)
    case 'finish-sign-in':
      return finishSignIn()
    case 'cancel-sign-in':
      return cancelSignIn()
    case 'start-capture':
      return startCapture(await chrome.tabs.get(message.tabId))
    case 'cancel-capture':
      return cancelCapture(message.tabId)
  }
}

chrome.runtime.onMessage.addListener((value: unknown, sender, reply: (answer: Answer) => void) => {
  const message = readMessage(value, sender)
  if (!message) return false
  // Before anything is awaited, or Chrome no longer counts it as the user's action.
  const inPanel = message.type === 'selection' || message.type === 'open-conversation' || message.type === 'open-picture' || (message.type === 'frame-selection' && message.action === 'ASK')
  if (inPanel) showPanel(sender.tab!)
  if (message.type === 'command' && !('tabId' in message)) run(message.command, sender.tab!)
  handle(message, sender).then(
    (answer) => reply(answer ?? { ok: true }),
    (error: unknown) => {
      logError(message.type, error)
      reply({ ok: false, problem: 'Party could not do that. Try again.' })
    },
  )
  return true
})

chrome.runtime.onConnect.addListener((port) => (port.name === ANSWER_PORT ? answerOverPort(port) : showListening(port)))
// The panel may be out of sight or closed while the person signs in on the website.
chrome.tabs.onUpdated.addListener((_, { url }) => void watchForSignIn(url).catch((error) => logError('sign in', error)))
// A capture that was under way ends with its tab.
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(`capture:${tabId}`)
  void forgetIntent(tabId)
  void forgetPicture(tabId)
})
