/** The Windows application's side of `@/platform`. */
import { lazy } from 'react'
import { AudioLines, Keyboard } from 'lucide-react'
import { ApiError, readJson } from '@ui/lib/http'
import type { Platform } from '@/platform'
import { watchedTransport } from './connection'
import { isPanel, native, onIntent, onSession, type PlainResponse } from './native'
import { About, ThisComputer } from './views/this-computer'
import { WaysIn } from './views/ways-in'

/** The label of the access token this window used last. A renewal replaces only that one. */
let used: string | null = null

/** What the server said to somebody who signs in. The tokens in it have stayed in the Rust part. */
async function entered(asked: Promise<PlainResponse>) {
  const { status, headers, body } = await asked.catch((problem) => {
    throw new ApiError(0, 'network', String(problem))
  })
  if (status !== 200) await readJson(new Response(body, { status, headers }))
}

export const platform: Platform = {
  kind: 'desktop',
  defaultBackend: 'http://localhost:8200',
  transport: watchedTransport,
  session: {
    load: native.loadSession,
    getAuth: async () => {
      const auth = await native.auth()
      used = auth?.accessToken ?? null
      return auth
    },
    setAuth: ({ accessToken, user }) => native.setUser(accessToken, user),
    signIn: (credentials) => entered(native.signIn(credentials)),
    signInWithBrowser: async (onCode, signal) => {
      const id = crypto.randomUUID()
      const stop = () => void native.stopWaiting(id)
      signal.throwIfAborted()
      signal.addEventListener('abort', stop, { once: true })
      try {
        await entered(native.signInWithBrowser(id, onCode))
      } finally {
        signal.removeEventListener('abort', stop)
      }
    },
    renew: () => native.renew(used),
    signOut: () => native.signOut(),
    forget: native.forget,
    follow: (changed) =>
      void onSession(({ auth, expired }) => {
        used = auth?.accessToken ?? null
        changed(auth, expired)
      }),
    refuseBackend: async () => null,
    setBackend: native.setBackend,
  },
  textSource: { label: 'Paste', kind: 'PASTED', read: async () => ({ text: (await native.clipboardText()).trim(), title: '', url: '' }) },
  capture: { start: async (atOnce = false, wholeScreen = false) => void (await native.startCapture(atOnce, wholeScreen).catch((problem) => Promise.reject(new Error(String(problem))))), cancel: (id) => void native.cancelCapture(id) },
  listener: {
    look: () => Promise.resolve({
      name: '',
      title: '',
      hint: 'Works with the Teams app, Zoom and everything else this computer plays, so close what the meeting should not contain.',
    }),
    choices: [
      { label: 'Only the others', description: 'What this computer plays. Your microphone stays off', sources: ['MEETING'] },
      { label: 'The others and me', description: 'Your microphone too, so your own words are written down. Muting yourself in the call does not mute it', sources: ['MICROPHONE', 'MEETING'] },
      { label: 'Only my microphone', description: 'For a talk in the room. It cannot tell who speaks', sources: ['MICROPHONE'] },
    ],
    start: async (sources, { onEvent, onEnd }) => {
      await native.startListening(sources, (event) => (event.type === 'ended' ? onEnd(event.problem) : onEvent(event))).catch((problem) => Promise.reject(new Error(String(problem))))
      const order = (name: 'pause' | 'resume' | 'stop') => () => void native.orderListening(name)
      return { pause: order('pause'), resume: order('resume'), stop: order('stop') }
    },
    endsWith: isPanel() ? 'Hiding it leaves a small sign on the screen that it listens.' : 'The taskbar says so too. Closing the window ends it.',
  },
  receiveIntents: (handle) => onIntent(handle),
  // Escape leaves what is open inside the window. It never closes the window itself.
  close: () => undefined,
  WaysIn,
  // The bar has a menu of its own. What concerns this computer is in the main window.
  views: isPanel() ? [] : [
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard, Component: lazy(() => import('./views/shortcuts')) },
    { id: 'speech', label: 'Speech', icon: AudioLines, Component: lazy(() => import('./views/speech')) },
  ],
  settings: isPanel() ? [] : [
    { title: 'This computer', Component: ThisComputer },
    { title: 'About', Component: About },
  ],
  words: {
    copyFailed: 'Windows did not allow copying. Click in the window and try again.',
    crashed: 'Something went wrong in Party. Close it and open it again.',
    serverHint: '',
    noSelection: 'There is no text on the clipboard. Copy some first, then try again.',
    openingText: 'Paste a text from any program. Then have it explained, summarized, improved or translated, or ask your own question.',
    openingImage: 'For charts, screenshots and diagrams: choose a picture, or capture part of your screen.',
    choosing: 'Choose an area on the screen.',
    captureTitle: 'Capture code or a problem on the screen',
    pictureHint: 'Capture part of the screen, choose a file, or paste a picture you have copied.',
    privacy: [
      'Party reads the clipboard only when you press Paste, and takes a picture only when you ask for one. The shortcut and the button of the bar take the whole screen that you are using, with everything on it, and send it at once. More settings can turn the sending off. Drawing an area sends only that area. Party itself is not in the picture.',
      'It reads selected text only when you press one of your shortcuts, and sends it at once, except for the ones that ask you first. Password fields are never read.',
      'Your questions and the answers are stored on your server. The server passes them to its AI provider to answer.',
      'You stay signed in through Windows Credential Manager, which keeps the session encrypted for your Windows account. Your password is never stored.',
      "The provider's keys stay on the server. This program never receives them.",
    ],
  },
}
