/**
 * What the assistant needs from the program it runs in. The extension and the Windows application each provide a module
 * with an object of this type, and their builds resolve `@platform` to it. Everything else here is the same for both.
 */
import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { Schema } from '@quickassist/shared-types'
import type { Intent, SelectedText } from './shared/intents'

/** `accessToken` identifies the token in use. In the Windows application it is only a label: the token stays in Rust. */
export type Auth = { accessToken: string; user: Schema<'UserOut'> }
export type Reply = { ok: true } | { ok: false; problem: string; status?: number; code?: string }

export type PageText = {
  text: string
  title: string
  url: string
  /** Characters of the whole text. More than `text` holds when the page was too long. */
  total: number
}

export type ExtraView = 'shortcuts' | 'speech'

export type SoundSource = Schema<'SoundSource'>
type SpeechEvents = Schema<'SpeechEvents'>
/** What the server hears. `interrupted`: the connection broke, and `ready` follows when it is back. */
export type SpeechEvent = SpeechEvents['ready' | 'text' | 'question' | 'behind'] | { type: 'interrupted' }
export type Listening = { pause: () => void; resume: () => void; stop: () => void }
export type ListeningHandlers = {
  onEvent: (event: SpeechEvent) => void
  /** Called once, and nothing follows it. Null when it ended because the user stopped. */
  onEnd: (problem: string | null) => void
}
/** Where the meeting is, as far as the program can see. */
export type MeetingPlace = { name: string; title: string; hint: string | null }

export type Listener = {
  /** Read again whenever the page about meetings is opened. */
  look: () => Promise<MeetingPlace>
  choices: { label: string; description: string; sources: SoundSource[] }[]
  /** Called while a click is handled, because a browser asks for permission only then. Rejects with an error to show. */
  start: (sources: SoundSource[], handlers: ListeningHandlers) => Promise<Listening>
  /** What stops listening besides the button. */
  endsWith: string
}

export type Platform = {
  kind: 'extension' | 'desktop'
  defaultBackend: string
  /** Replaces `fetch`, for a program that sends its requests itself. */
  transport?: (url: string, init: RequestInit) => Promise<Response>
  /** Where the session is kept. All windows of one program share it. */
  session: {
    /** `canRenew`: there was a session, and a new access token can be asked for. */
    load: () => Promise<{ backendUrl: string; canRenew: boolean }>
    getAuth: () => Promise<Auth | null>
    setAuth: (auth: Auth) => Promise<void>
    signIn: (credentials: Schema<'LoginInput'>) => Promise<void>
    /**
     * Opens the website in the browser and waits until the person has agreed there. `onCode` gets what both places show.
     * Resolves when the session is kept, so that `getAuth` answers. Rejects with an ApiError. `signal` ends the waiting.
     */
    signInWithBrowser?: (onCode: (code: string) => void, signal: AbortSignal) => Promise<void>
    renew: () => Promise<Reply>
    signOut: (accessToken: string | null) => Promise<void>
    forget: () => Promise<void>
    /** Called with null when another window has signed out, or when its session has `expired`. */
    follow: (changed: (auth: Auth | null, expired?: boolean) => void) => void
    /** Returns why the server may not be used. */
    refuseBackend: (origin: string) => Promise<string | null>
    setBackend: (origin: string) => Promise<void>
  }
  /** Where a button takes text from. `read` throws an error whose message can be shown. */
  textSource: { label: string; kind: 'SELECTION' | 'PASTED'; read: () => Promise<SelectedText> }
  readPage?: (limit: number) => Promise<PageText>
  /** `atOnce` answers the picture without another press, where the user wants that. */
  capture: { start: (atOnce?: boolean, wholeScreen?: boolean) => Promise<void>; cancel: (id: number) => void }
  /** Hears a meeting. Missing where that is not possible. */
  listener?: Listener
  /** What the user asked for outside the assistant's own window. Returns a function that stops listening. */
  receiveIntents: (handle: (intent: Intent) => void) => () => void
  close: () => void
  /** Shown in an empty conversation. */
  WaysIn: ComponentType
  /** Above it in every mode: something worth turning on that is still off. */
  Invite?: ComponentType
  /** Pages that only this program has. */
  views: { id: ExtraView; label: string; icon: LucideIcon; Component: ComponentType }[]
  /** Parts of Settings that only this program has. */
  settings: { title: string; Component: ComponentType }[]
  words: {
    copyFailed: string
    crashed: string
    /** What happens when the server is changed, before and after signing in. */
    serverHint: string
    noSelection: string
    openingText: string
    openingImage: string
    choosing: string
    captureTitle: string
    /** Shown while there is no picture yet. */
    pictureHint: string
    privacy: string[]
  }
}
