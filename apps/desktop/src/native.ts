/** Calls into the Rust part (`src-tauri/src`). Everything the pages cannot do themselves goes through here. */
import { Channel, invoke } from '@tauri-apps/api/core'
import { emit, listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type { Theme } from '@/api/theme'
import type { Auth, Reply, SoundSource, SpeechEvent } from '@/platform'
import type { Intent, IntentBody } from '@/shared/intents'

/** Grows with every answer of the program about settings or keys. */
type Answer = { revision: number }
/** An answer and the announcement of the same change come by different ways, so an older one can arrive last. The newest counts. */
export const newest = <T extends Answer>(now: T | null, next: T) => (now && next.revision < now.revision ? now : next)

export type Settings = Answer & {
  backendUrl: string
  startMinimized: boolean
  startWithWindows: boolean
  /** Null until the user has been asked. */
  closeToTray: boolean | null
  welcomed: boolean
  /** Null follows the choice made in Windows. */
  microphone: string | null
  shortcutsOn: boolean
  copySelection: boolean
  /** A picture captured from the bar is answered as soon as it is taken. */
  answerCaptures: boolean
  /** In percent. */
  opacity: number
  /** Of the bar only. The large window follows the account. */
  barTheme: Theme
  version: string
}
export type SettingsChange = Partial<Omit<Settings, 'backendUrl' | 'version' | 'shortcutsOn' | 'revision'>>
/** In `src-tauri/src/shortcuts.rs`. */
export type Action =
  | 'answer'
  | 'explain'
  | 'summarize'
  | 'rewrite'
  | 'translate'
  | 'solve'
  | 'debug'
  | 'capture'
  | 'area'
  | 'analyse'
  | 'open'
  | 'hide'
  | 'restore'
  | 'cancel'
  | 'clear'
  | 'listen'
  | 'pause'
  | 'send'
  | 'result'
  | 'move_left'
  | 'move_right'
  | 'move_up'
  | 'move_down'
  | 'scroll_up'
  | 'scroll_down'
  | 'previous'
  | 'next'
export type Shortcut = {
  action: Action
  keys: string | null
  enabled: boolean
  default: string | null
  /** What else uses these keys. */
  warning: string | null
  /** Why they do not work now. */
  problem: string | null
}
export type Shortcuts = Answer & { on: boolean; actions: Shortcut[] }
export type Microphone = { id: string; name: string; isDefault: boolean }
export type PlainResponse = { status: number; headers: Record<string, string>; body: string }
/** Shares of the layer, from 0 to 1. */
export type Drawn = { x: number; y: number; width: number; height: number }
/** What only the bar understands. `tuck` makes it small, and large again. `result` hides or shows the answer; `show` only shows it. */
export type BarIntent = { kind: 'listen' | 'pause' | 'send' | 'tuck' } | { kind: 'result'; show: boolean } | { kind: 'scroll' | 'step'; by: 1 | -1 }
/** The picture itself is fetched once, by the window that asked for it. */
type NativeIntent = IntentBody | BarIntent | { kind: 'captured'; capture: number; width: number; height: number; answer: boolean }

export const native = {
  settings: () => invoke<Settings>('settings_get'),
  changeSettings: (change: SettingsChange) => invoke<Settings>('settings_change', { change }),
  quit: () => invoke<void>('quit_app'),
  /** After the first start: the large window makes room for the bar. */
  begin: () => invoke<void>('begin'),
  closeMain: (keepRunning: boolean) => invoke<void>('close_main', { keepRunning }),

  loadSession: () => invoke<{ backendUrl: string; canRenew: boolean }>('session_load'),
  auth: () => invoke<Auth | null>('session_auth'),
  setUser: (label: string, user: Auth['user']) => invoke<void>('session_set_user', { label, user }),
  signIn: (credentials: object) => invoke<PlainResponse>('session_sign_in', { credentials }),
  /** Resolves when the person has agreed on the website, or will not any more. `id` is for `stopWaiting`. */
  signInWithBrowser: (id: string, onCode: (code: string) => void) => {
    const codes = new Channel<string>()
    codes.onmessage = onCode
    return invoke<PlainResponse>('session_sign_in_with_browser', { id, codes })
  },
  stopWaiting: (id: string) => invoke<void>('session_stop_waiting', { id }),
  renew: (failed: string | null) => invoke<Reply>('session_renew', { failed }),
  signOut: () => invoke<void>('session_sign_out'),
  forget: () => invoke<void>('session_forget'),
  setBackend: (origin: string) => invoke<void>('session_set_backend', { origin }),

  /** `atOnce` answers the picture without another press, if the user has left that on. */
  startCapture: (atOnce: boolean, wholeScreen: boolean) => invoke<number>('capture_start', { atOnce, wholeScreen }),
  captureMode: () => invoke<boolean>('capture_mode'),
  cancelCapture: (id: number | null) => invoke<void>('capture_cancel', { id }),
  /** The layer appears once it can react to the user. Gives the windows under it, as shares of it, from front to back. */
  showLayer: () => invoke<Drawn[]>('capture_ready'),
  takeCapture: (drawn: Drawn) => invoke<void>('capture_take', { drawn }),
  picture: (id: number) => invoke<ArrayBuffer>('capture_picture', { id }),

  clipboardText: () => invoke<string>('clipboard_text'),

  shortcuts: () => invoke<Shortcuts>('shortcuts_get'),
  turnShortcuts: (on: boolean) => invoke<Shortcuts>('shortcuts_turn', { on }),
  checkShortcut: (action: Action, keys: string) => invoke<{ warning: string | null }>('shortcuts_check', { action, keys }),
  setShortcut: (action: Action, keys: string | null, enabled: boolean) => invoke<Shortcuts>('shortcuts_set', { action, keys, enabled }),
  resetShortcuts: () => invoke<Shortcuts>('shortcuts_reset'),
  /** `recording` gives the keys back while new ones are pressed. `trying` makes shortcuts only report themselves. */
  shortcutsMode: (mode: { recording: boolean; trying: boolean }) => invoke<Shortcuts>('shortcuts_mode', mode),

  panelReady: (ready: boolean) => invoke<void>('panel_ready', { ready }),
  /** Some keys are taken from other programs only while they have a use here. */
  panelState: (state: { writing: boolean; waiting: boolean; reading: boolean; hearing: boolean }) => invoke<void>('panel_state', state),
  fitPanel: (width: number, height: number) => invoke<void>('panel_fit', { width, height }),
  /** Back to the middle of the upper edge of the screen. */
  homePanel: () => invoke<void>('panel_home'),
  hidePanel: () => invoke<void>('panel_hide'),
  dragPanel: () => getCurrentWindow().startDragging(),
  expandPanel: (conversation: string | null) => invoke<void>('panel_expand', { conversation }),

  microphones: () => invoke<Microphone[]>('microphones'),
  startMicrophoneTest: (id: string | null, onLevel: (level: number) => void) => {
    const levels = new Channel<number>()
    levels.onmessage = onLevel
    return invoke<void>('microphone_test_start', { id, levels })
  },
  stopMicrophoneTest: () => invoke<void>('microphone_test_stop'),

  /** Resolves when the microphone and the speaker are open. */
  startListening: (sources: SoundSource[], onEvent: (event: SpeechEvent | { type: 'ended'; problem: string | null }) => void) => {
    const events = new Channel<SpeechEvent | { type: 'ended'; problem: string | null }>()
    events.onmessage = onEvent
    return invoke<void>('listen_start', { sources, events })
  },
  orderListening: (order: 'pause' | 'resume' | 'stop') => invoke<void>('listen_order', { order }),
}

export const windowLabel = () => getCurrentWebviewWindow().label
/** This page is the bar, not the main window. */
export const isPanel = () => '__TAURI_INTERNALS__' in window && windowLabel() === 'panel'

/** Listens until the returned function is called, even when that happens before Tauri has answered. */
function follow<T>(start: (handle: (event: { payload: T }) => void) => Promise<() => void>, handle: (payload: T) => void) {
  const stop = start(({ payload }) => handle(payload))
  return () => void stop.then((end) => end())
}
export const onSettings = (handle: (settings: Settings) => void) => follow<Settings>((on) => listen('settings-changed', on), handle)
export const onSession = (handle: (change: { auth: Auth | null; expired: boolean }) => void) =>
  follow<{ auth: Auth | null; expired: boolean }>((on) => listen('session-changed', on), handle)
export const onCloseRequest = (handle: () => void) => follow<null>((on) => getCurrentWebviewWindow().listen('close-requested', on), handle)

/** The other window has a list of conversations too. */
export const tellSaved = () => void emit('conversation-saved', windowLabel())
export const onSaved = (handle: () => void) => follow<string>((on) => listen('conversation-saved', on), (from) => from !== windowLabel() && handle())
export const onShortcuts = (handle: (shortcuts: Shortcuts) => void) => follow<Shortcuts>((on) => listen('shortcuts-changed', on), handle)
export const onTried = (handle: (action: Action) => void) => follow<Action>((on) => listen('shortcut-tried', on), handle)

const withId = (intent: IntentBody): Intent => ({ ...intent, id: crypto.randomUUID() })
const isForBar = (intent: NativeIntent): intent is BarIntent => ['listen', 'pause', 'send', 'tuck', 'result', 'scroll', 'step'].includes(intent.kind)

export function onIntent(handle: (intent: Intent) => void, handleBar: (intent: BarIntent) => void = () => undefined) {
  const receive = async (intent: NativeIntent) => {
    if (isForBar(intent)) return handleBar(intent)
    if (intent.kind !== 'captured') return handle(withId(intent))
    const { toDataUrl } = await import('@/shared/data-url')
    const { capture, width, height, answer } = intent
    try {
      const dataUrl = await toDataUrl(new Blob([await native.picture(capture)], { type: 'image/png' }))
      handle(withId({ kind: 'image', image: { dataUrl, width, height, name: 'Picture of the screen' }, answer }))
    } catch (error) {
      handle(withId({ kind: 'problem', message: String(error) }))
    }
  }
  const listening = getCurrentWebviewWindow().listen<NativeIntent>('intent', ({ payload }) => void receive(payload))
  if (!isPanel()) return () => void listening.then((stop) => stop())
  // What a shortcut asked for waits until someone listens.
  void listening.then(() => native.panelReady(true))
  return () => {
    void native.panelReady(false)
    void listening.then((stop) => stop())
  }
}
