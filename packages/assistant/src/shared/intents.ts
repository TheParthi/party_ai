/**
 * How the rest of the program tells the assistant what the user asked for. An intent is only ever created by a
 * user's click or key press.
 */
/** Characters. */
export const MAX_SELECTION_CHARS = 50_000

export type Mode = 'ask' | 'text' | 'image' | 'code'

/**
 * Chosen in the right-click menu, by shortcut or on the button beside a selection. For `ANSWER` the server finds out
 * what the text is. `SOLVE` writes a program for it.
 */
export const SELECTION_ACTIONS = ['ASK', 'ANSWER', 'EXPLAIN', 'SUMMARIZE', 'REWRITE', 'TRANSLATE', 'SOLVE', 'DEBUG'] as const
export type SelectionAction = (typeof SELECTION_ACTIONS)[number]

export type SelectedText = { text: string; title: string; url: string; surrounding?: string }

export type CapturedImage = { dataUrl: string; width: number; height: number; name: string }

export type IntentBody =
  | { kind: 'open'; mode: Mode }
  | { kind: 'settings' }
  /** The page where the user can start listening. It never starts by itself. */
  | { kind: 'meeting' }
  /** `ASK` attaches the text and waits for a question. The other actions are sent at once. */
  | { kind: 'selection'; action: SelectionAction; selection: SelectedText }
  /** The user is choosing an area. `capture` cancels it: the tab in Chrome, the attempt in Windows. */
  | { kind: 'capturing'; capture: number }
  /** With `answer` the user has asked for the answer by taking the picture. */
  | { kind: 'image'; image: CapturedImage; answer?: boolean }
  | { kind: 'capture-cancelled' }
  /** Have the pictures explained that wait beside the question field. */
  | { kind: 'analyse' }
  /** Stop the answer that is being written. */
  | { kind: 'stop' }
  /** Start with an empty conversation. The one before stays in the list. */
  | { kind: 'clear' }
  | { kind: 'conversation'; conversation: string }
  | { kind: 'problem'; message: string }

export type Intent = IntentBody & { id: string }
