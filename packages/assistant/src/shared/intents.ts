/**
 * How the rest of the program tells the assistant what the user asked for. An intent is only ever created by a
 * user's click or key press.
 */
/** Characters. */
export const MAX_SELECTION_CHARS = 50_000

export type Mode = 'ask' | 'text' | 'image' | 'code'

/** Chosen in the right-click menu, by shortcut or on the button beside a selection. */
export type SelectionAction = 'ASK' | 'EXPLAIN' | 'SUMMARIZE' | 'TRANSLATE'

export type SelectedText = { text: string; title: string; url: string; surrounding?: string }

export type CapturedImage = { dataUrl: string; width: number; height: number; name: string }

export type IntentBody =
  | { kind: 'open'; mode: Mode }
  | { kind: 'settings' }
  /** `ASK` attaches the text and waits for a question. The other actions are sent at once. */
  | { kind: 'selection'; action: SelectionAction; selection: SelectedText }
  /** The user is choosing an area. `capture` cancels it: the tab in Chrome, the attempt in Windows. */
  | { kind: 'capturing'; capture: number }
  | { kind: 'image'; image: CapturedImage }
  | { kind: 'capture-cancelled' }
  | { kind: 'problem'; message: string }

export type Intent = IntentBody & { id: string }
