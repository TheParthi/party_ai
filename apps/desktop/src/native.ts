/** Calls into the Rust part (`src-tauri/src`). Everything the pages cannot do themselves goes through here. */
import { Channel, invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import type { Auth, Reply } from '@/platform'
import type { Intent, IntentBody } from '@/shared/intents'

export type Settings = {
  backendUrl: string
  startMinimized: boolean
  startWithWindows: boolean
  /** Null until the user has been asked. */
  closeToTray: boolean | null
  welcomed: boolean
  /** Null follows the choice made in Windows. */
  microphone: string | null
  version: string
}
export type SettingsChange = Partial<Omit<Settings, 'backendUrl' | 'version'>>
export type Microphone = { id: string; name: string; isDefault: boolean }
export type PlainResponse = { status: number; headers: Record<string, string>; body: string }
/** Shares of the layer, from 0 to 1. */
export type Drawn = { x: number; y: number; width: number; height: number }
/** The picture itself is fetched once, by the window that asked for it. */
type NativeIntent = IntentBody | { kind: 'captured'; capture: number; width: number; height: number }

export const native = {
  settings: () => invoke<Settings>('settings_get'),
  changeSettings: (change: SettingsChange) => invoke<Settings>('settings_change', { change }),
  closeMain: (keepRunning: boolean) => invoke<void>('close_main', { keepRunning }),

  loadSession: () => invoke<{ backendUrl: string; canRenew: boolean }>('session_load'),
  auth: () => invoke<Auth | null>('session_auth'),
  setUser: (label: string, user: Auth['user']) => invoke<void>('session_set_user', { label, user }),
  signIn: (credentials: object) => invoke<PlainResponse>('session_sign_in', { credentials }),
  renew: (failed: string | null) => invoke<Reply>('session_renew', { failed }),
  signOut: () => invoke<void>('session_sign_out'),
  forget: () => invoke<void>('session_forget'),
  setBackend: (origin: string) => invoke<void>('session_set_backend', { origin }),

  startCapture: () => invoke<number>('capture_start'),
  cancelCapture: (id: number | null) => invoke<void>('capture_cancel', { id }),
  takeCapture: (drawn: Drawn) => invoke<void>('capture_take', { drawn }),
  picture: (id: number) => invoke<ArrayBuffer>('capture_picture', { id }),

  clipboardText: () => invoke<string>('clipboard_text'),

  microphones: () => invoke<Microphone[]>('microphones'),
  startMicrophoneTest: (id: string | null, onLevel: (level: number) => void) => {
    const levels = new Channel<number>()
    levels.onmessage = onLevel
    return invoke<void>('microphone_test_start', { id, levels })
  },
  stopMicrophoneTest: () => invoke<void>('microphone_test_stop'),
}

export const windowLabel = () => getCurrentWebviewWindow().label

/** Listens until the returned function is called, even when that happens before Tauri has answered. */
function follow<T>(start: (handle: (event: { payload: T }) => void) => Promise<() => void>, handle: (payload: T) => void) {
  const stop = start(({ payload }) => handle(payload))
  return () => void stop.then((end) => end())
}
export const onSettings = (handle: (settings: Settings) => void) => follow<Settings>((on) => listen('settings-changed', on), handle)
export const onSession = (handle: (change: { auth: Auth | null; expired: boolean }) => void) =>
  follow<{ auth: Auth | null; expired: boolean }>((on) => listen('session-changed', on), handle)
export const onCloseRequest = (handle: () => void) => follow<null>((on) => getCurrentWebviewWindow().listen('close-requested', on), handle)

const withId = (intent: IntentBody): Intent => ({ ...intent, id: crypto.randomUUID() })

export function onIntent(handle: (intent: Intent) => void) {
  const receive = async (intent: NativeIntent) => {
    if (intent.kind !== 'captured') return handle(withId(intent))
    const { toDataUrl } = await import('@/shared/data-url')
    const { capture, width, height } = intent
    try {
      const dataUrl = await toDataUrl(new Blob([await native.picture(capture)], { type: 'image/png' }))
      handle(withId({ kind: 'image', image: { dataUrl, width, height, name: 'Part of the screen' } }))
    } catch (error) {
      handle(withId({ kind: 'problem', message: String(error) }))
    }
  }
  return follow<NativeIntent>((on) => getCurrentWebviewWindow().listen('intent', on), (intent) => void receive(intent))
}
