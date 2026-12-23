/** Turns what the user chose into a request. The panel's components never build request bodies themselves. */
import type { SelectedText, SelectionAction } from '@/shared/intents'
import type { Outgoing } from './chat'

const PATH = '/answer/text/stream'

/** Stands between the question and the text it is about. */
const SELECTED = '\n\nSelected text:\n'

const INSTRUCTION: Record<Exclude<SelectionAction, 'ASK'>, string> = {
  EXPLAIN: 'Explain this text.',
  SUMMARIZE: 'Summarize this text.',
  TRANSLATE: 'Translate this text into English. If it is English already, say so.',
}

export function question(text: string): Outgoing {
  return { path: PATH, body: { message: text }, content: text }
}

/** `text` is the user's own question and is only used by `ASK`. */
export function aboutSelection(action: SelectionAction, selection: SelectedText, text = ''): Outgoing {
  const instruction = action === 'ASK' ? text : INSTRUCTION[action]
  return question(`${instruction}${SELECTED}${selection.text}`)
}

/** Takes a stored question apart again, so that the text from the page can be shown as a quote. */
export function readQuestion(content: string): { text: string; quote: string | null } {
  const at = content.indexOf(SELECTED)
  return at < 0 ? { text: content, quote: null } : { text: content.slice(0, at), quote: content.slice(at + SELECTED.length) }
}
