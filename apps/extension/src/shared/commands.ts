/** What a shortcut can do, and the keys it has until the user chooses others. No React here: content scripts use it. */
import type { SelectionAction } from '@/shared/intents'
import { getLocal } from './storage'

/** The names in scripts/manifest.mjs, and `toggle-answer`, which only pages and the panel know. */
export type Command =
  | 'open-assistant'
  | 'capture-page'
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
  { command: 'capture-page', label: 'Answer the whole page as a picture', keys: 'Alt+X' },
  { command: 'capture-region', label: 'Answer a part of the page as a picture', keys: 'Alt+Shift+X' },
  { command: 'toggle-answer', label: 'Hide or show the answer on the page', keys: 'Alt+H' },
  { command: 'toggle-panel', label: 'Hide or show the panel', keys: 'Alt+Q' },
  { command: 'open-coding', label: 'Open the Code tab', keys: null },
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
  // Keys that the user gave to a command stay theirs, also when a newer command would have them at first.
  const taken = new Set(Object.values(chosen).filter((keys): keys is string => Boolean(keys)))
  const all = COMMANDS.map(({ command, keys }) => [command, command in chosen ? chosen[command] : keys && !taken.has(keys) ? keys : null] as const)
  return Object.fromEntries(all.filter(([, keys]) => keys))
}
