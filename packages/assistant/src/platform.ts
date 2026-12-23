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
  capture: { start: () => Promise<void>; cancel: (id: number) => void }
  /** What the user asked for outside the assistant's own window. Returns a function that stops listening. */
  receiveIntents: (handle: (intent: Intent) => void) => () => void
  close: () => void
  /** Buttons beside the title of the conversation. */
  HeaderActions?: ComponentType
  /** Shown in an empty conversation. */
  WaysIn: ComponentType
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
