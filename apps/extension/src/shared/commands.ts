/** What a shortcut can do, and the keys it has until the user chooses others. No React here: content scripts use it. */
import type { SelectionAction } from '@/shared/intents'
import { getLocal } from './storage'

/** The names in scripts/manifest.mjs, and `toggle-answer`, which only pages and the panel know. */
export type Command =
  | 'open-assistant'
  | 'capture-region'
  | 'ask-selection'
  | 'open-coding'
  | 'answer-selection'
  | 'explain-selection'
  | 'summarize-selection'
  | 'rewrite-selection'
  | 'translate-selection'
  | 'generate-code'
  | 'debug-code'
  | 'analyse-image'
  | 'toggle-panel'
  | 'toggle-answer'
  | 'stop-answer'
  | 'clear-conversation'

/** The user's keys by command. A command that is missing here has none. */
export type KeyMap = Partial<Record<Command, string>>

export const COMMANDS: { command: Command; label: string; keys: string | null }[] = [
  { command: 'answer-selection', label: 'Answer the selected question', keys: 'Alt+A' },
  { command: 'explain-selection', label: 'Explain the selected text', keys: 'Alt+E' },
  { command: 'summarize-selection', label: 'Summarize the selected text', keys: 'Alt+S' },
  { command: 'generate-code', label: 'Write a program for the selected problem', keys: 'Alt+C' },
  { command: 'debug-code', label: 'Find the problem in the selected code', keys: null },
  { command: 'translate-selection', label: 'Translate the selected text', keys: 'Alt+T' },
  { command: 'rewrite-selection', label: 'Rewrite the selected text', keys: 'Alt+R' },
  { command: 'ask-selection', label: 'Ask about the selected text in the panel', keys: 'Alt+W' },
  { command: 'capture-region', label: 'Answer a part of the page as a picture', keys: 'Alt+X' },
  { command: 'toggle-answer', label: 'Hide or show the answer on the page', keys: 'Alt+H' },
  { command: 'toggle-panel', label: 'Show or hide the panel', keys: 'Alt+Q' },
  { command: 'open-coding', label: 'Open Code', keys: null },
  { command: 'analyse-image', label: 'Explain the captured picture', keys: null },
  { command: 'stop-answer', label: 'Stop the answer', keys: null },
  { command: 'clear-conversation', label: 'New conversation', keys: null },
]
const NAMES: readonly string[] = [...COMMANDS.map(({ command }) => command), 'open-assistant']
export const isCommand = (value: unknown): value is Command => NAMES.includes(value as string)

/** These work on the selected text and answer beside it. */
export const ON_SELECTION: Partial<Record<Command, Exclude<SelectionAction, 'ASK'>>> = {
  'answer-selection': 'ANSWER',
  'explain-selection': 'EXPLAIN',
  'summarize-selection': 'SUMMARIZE',
  'rewrite-selection': 'REWRITE',
  'translate-selection': 'TRANSLATE',
  'generate-code': 'SOLVE',
  'debug-code': 'DEBUG',
}

export async function readKeys(): Promise<KeyMap> {
  const { keys: chosen } = await getLocal()
  const all = COMMANDS.map(({ command, keys }) => [command, command in chosen ? chosen[command] : keys] as const)
  return Object.fromEntries(all.filter(([, keys]) => keys))
}

const KEPT = ['Ctrl+T', 'Ctrl+N', 'Ctrl+W', 'Ctrl+Shift+T', 'Ctrl+Shift+N', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Alt+F4', 'Alt+Tab', 'Alt+Space', 'F11']
const EDITING = ['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Z', 'Ctrl+Y']

/** Why these keys cannot be used, or null. */
export function refuseKeys(command: Command, keys: string, used: KeyMap): string | null {
  if (keys.includes('Win+')) return 'Windows keeps the combinations with its own key.'
  if (!/^(Ctrl|Alt)\+/.test(keys) && !/^(Shift\+)?F\d+$/.test(keys)) return 'Use Ctrl or Alt together with another key, or a function key.'
  if (KEPT.includes(keys)) return 'Chrome or Windows keeps these keys for itself. Choose others.'
  if (EDITING.includes(keys)) return 'These keys are needed for copying and editing. Choose others.'
  const other = COMMANDS.find((row) => row.command !== command && used[row.command] === keys)
  return other ? `“${other.label}” has these keys already.` : null
}
