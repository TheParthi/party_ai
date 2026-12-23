/** The extension's side of `@/platform`. */
import type { Auth, Platform } from '@/platform'
import { logError } from '@/shared/log'
import { forgetTokens, signIn, signOut } from './api/tokens'
import { SelectionButtonSites } from './settings/selection-button-sites'
import { Shortcuts } from './settings/shortcuts'
import { WaysIn } from './settings/ways-in'
import { receiveIntents } from './shared/intents'
import { sendToBackground } from './shared/messages'
import { DEFAULT_BACKEND, getAuth, getLocal, setAuth, setLocal } from './shared/storage'
import { listen } from './meeting/listen'
import { placeOf } from './meeting/places'
import { activeTab, readPage, readSelection } from './shared/tabs'

export const platform: Platform = {
  kind: 'extension',
  defaultBackend: DEFAULT_BACKEND,
  session: {
    load: async () => {
      const { backendUrl, csrfToken } = await getLocal()
      return { backendUrl, canRenew: csrfToken !== null }
    },
    getAuth,
    setAuth,
    signIn,
    renew: () => sendToBackground({ type: 'renew-session' }),
    signOut,
    forget: forgetTokens,
    follow: (changed) =>
      chrome.storage.session.onChanged.addListener((changes) => {
        if (changes.auth) changed((changes.auth.newValue as Auth | undefined) ?? null)
      }),
    refuseBackend: async (origin) =>
      (await chrome.permissions.request({ origins: [`${origin}/*`] })) ? null : 'Chrome needs your permission to contact this server.',
    setBackend: (origin) => setLocal({ backendUrl: origin }),
  },
  textSource: { label: 'Selection', kind: 'SELECTION', read: async () => readSelection(await activeTab()) },
  readPage: async (limit) => readPage(await activeTab(), limit),
  capture: {
    start: async () => void (await sendToBackground({ type: 'start-capture', tabId: (await activeTab()).id! })),
    cancel: (tabId) => void sendToBackground({ type: 'cancel-capture', tabId }),
  },
  listener: {
    look: async () => placeOf(await activeTab()),
    choices: [
      { label: 'The meeting and my microphone', description: 'What the others say, from this tab, and what you say', sources: ['MICROPHONE', 'MEETING'] },
      { label: 'Only the meeting', description: 'The sound of this tab', sources: ['MEETING'] },
      { label: 'Only my microphone', description: 'For a talk in the room. It cannot tell who speaks', sources: ['MICROPHONE'] },
    ],
    start: listen,
    endsWith: 'Closing this panel or the tab ends it too.',
  },
  receiveIntents: (handle) => {
    let stop: () => void = () => undefined
    let gone = false
    chrome.windows
      .getCurrent()
      .then(({ id }) => {
        if (!gone && id !== undefined) stop = receiveIntents(id, handle)
      })
      .catch((error) => logError('window', error))
    return () => {
      gone = true
      stop()
    }
  },
  close: () => window.close(),
  WaysIn,
  views: [],
  settings: [
    { title: 'Button on selected text', Component: SelectionButtonSites },
    { title: 'Shortcuts', Component: Shortcuts },
  ],
  words: {
    copyFailed: 'Chrome did not allow copying. Click in the panel and try again.',
    crashed: 'Something went wrong in the extension. Close the panel and open it again.',
    serverHint: 'Chrome will ask for your permission to contact it.',
    noSelection: 'No text is selected on the page. Select some, then try again.',
    openingText:
      'Take the text you selected, the whole page, or paste some. Then have it explained, summarized, improved or translated, or ask your own question.',
    openingImage: 'For charts, screenshots and diagrams: ask about a picture, or about part of the page as a picture.',
    choosing: 'Choose an area on the page.',
    captureTitle: 'Capture code or a problem on the page',
    pictureHint: 'From another program: take a screenshot of it, then paste it here.',
    privacy: [
      'Nothing leaves a page until you press a button or a shortcut that sends it. Before a whole page is sent, you can read what will be sent.',
      'A picture of the page is taken only after you choose an area and confirm it. You see it here before you send it.',
      'Your questions and the answers are stored on your server. The server passes them to its AI provider to answer.',
      "Your password and the provider's keys are never stored in this extension.",
    ],
  },
}
