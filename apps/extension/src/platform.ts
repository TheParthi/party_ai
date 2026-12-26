/** The extension's side of `@/platform`. */
import type { Auth, Platform } from '@/platform'
import { signInWithBrowser } from './api/sign-in'
import { forgetTokens, signIn, signOut } from './api/tokens'
import { SelectionButtonSites } from './settings/selection-button-sites'
import { Shortcuts } from './settings/shortcuts'
import { WaysIn } from './settings/ways-in'
import { receiveIntents } from './shared/intents'
import { sendToBackground } from './shared/messages'
import { DEFAULT_BACKEND, getAuth, getLocal, getSignIn, setAuth, setLocal } from './shared/storage'
import { ownTab } from './shared/panel'
import { listen } from './meeting/listen'
import { placeOf } from './meeting/places'
import { activeTab, readPage, readSelection } from './shared/tabs'

export const platform: Platform = {
  kind: 'extension',
  defaultBackend: DEFAULT_BACKEND,
  session: {
    load: async () => {
      // Confirmed on the website while nothing of ours was open.
      if (await getSignIn()) await sendToBackground({ type: 'finish-sign-in' })
      const { backendUrl, csrfToken } = await getLocal()
      return { backendUrl, canRenew: csrfToken !== null }
    },
    getAuth,
    setAuth,
    signIn,
    signInWithBrowser,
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
      { label: 'Only the others', description: 'The sound of this tab. Your microphone stays off', sources: ['MEETING'] },
      { label: 'The others and me', description: 'Your microphone too, so your own words are written down', sources: ['MICROPHONE', 'MEETING'] },
      { label: 'Only my microphone', description: 'For a talk in the room. It cannot tell who speaks', sources: ['MICROPHONE'] },
    ],
    start: listen,
    endsWith: 'Closing this panel or the tab ends it too.',
  },
  receiveIntents: (handle) => {
    const tab = ownTab()
    return tab === null ? () => undefined : receiveIntents(tab, handle)
  },
  close: () => window.close(),
  WaysIn,
  views: [],
  settings: [
    { title: 'Answers under selected text', Component: SelectionButtonSites },
    { title: 'Shortcuts', Component: Shortcuts },
  ],
  words: {
    copyFailed: 'Chrome did not allow copying. Click in the panel and try again.',
    crashed: 'Something went wrong in the extension. Close the panel and open it again.',
    serverHint: 'Another server can be used instead: enter its address.',
    noSelection: 'No text is selected on the page. Select some, then try again.',
    openingText:
      'Take the text you selected, the whole page, or paste some. Then have it explained, summarized, improved or translated, or ask your own question.',
    openingImage: 'For charts, screenshots and diagrams: ask about a picture, or about part of the page as a picture.',
    choosing: 'Choose an area on the page.',
    captureTitle: 'Capture code or a problem on the page',
    pictureHint: 'From another program: take a screenshot of it, then paste it here.',
    privacy: [
      'Nothing leaves a page until you press a button or a shortcut that sends it. Before a whole page is sent, you can read what will be sent.',
      'A picture of the page is taken only when you press the key or the button for it. In the panel you see it before you send it; on the page it is answered at once.',
      'Your questions and the answers are stored on your server. The server passes them to its AI provider to answer.',
      "Your password and the provider's keys are never stored in this extension.",
    ],
  },
}
