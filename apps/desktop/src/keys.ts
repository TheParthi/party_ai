/** Keys that work while the window is in front. */
import { chat } from '@/panel/chat'
import { isBlank } from '@/panel/header'
import { MODES } from '@/panel/modes/registry'
import { startNew, update } from '@/panel/workspace'

type InWindow = { keys: string; label: string; matches: (event: KeyboardEvent) => boolean; run: (event: KeyboardEvent) => void }

const withControl = (event: KeyboardEvent) => event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey

export const IN_WINDOW: InWindow[] = [
  { keys: 'Ctrl+N', label: 'New conversation', matches: (event) => withControl(event) && event.key.toLowerCase() === 'n', run: () => !isBlank(chat.get()) && startNew() },
  { keys: 'Ctrl+H', label: 'Conversations', matches: (event) => withControl(event) && event.key.toLowerCase() === 'h', run: () => update({ view: 'conversations' }) },
  { keys: 'Ctrl+,', label: 'Settings', matches: (event) => withControl(event) && event.key === ',', run: () => update({ view: 'settings' }) },
  {
    // Ctrl+1 to Ctrl+3 work everywhere, for the bar.
    keys: `Alt+1 to Alt+${MODES.length}`,
    label: 'Ask, Text, Image and Code',
    matches: (event) => event.altKey && !event.ctrlKey && !event.shiftKey && Number(event.key) >= 1 && Number(event.key) <= MODES.length,
    run: (event) => update({ view: 'chat', mode: MODES[Number(event.key) - 1]!.id, notice: null, focusQuestion: true }),
  },
]

/** Reloading the page would lose an unsent question, and printing it makes no sense. */
export const isBrowserKey = (event: KeyboardEvent) => event.key === 'F5' || (withControl(event) && ['r', 'p'].includes(event.key.toLowerCase()))

export function handleKeys(event: KeyboardEvent) {
  if (event.defaultPrevented || document.querySelector('[role=dialog],[role=alertdialog]')) return
  const found = IN_WINDOW.find(({ matches }) => matches(event))
  if (found) found.run(event)
  if (found || (import.meta.env.PROD && isBrowserKey(event))) event.preventDefault()
}
