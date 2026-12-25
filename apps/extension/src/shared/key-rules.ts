/** Which keys a command can have, and what the user should know about them. */
import { COMMANDS, type Command, type KeyMap } from './commands'

/** Chrome or Windows takes these before a page or an extension hears of them. */
const KEPT = [
  ...['Ctrl+T', 'Ctrl+N', 'Ctrl+W', 'Ctrl+Shift+T', 'Ctrl+Shift+N', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+PageUp', 'Ctrl+PageDown', 'Ctrl+F4', 'F11'],
  ...['Alt+F4', 'Alt+Tab', 'Alt+Shift+Tab', 'Alt+Esc', 'Alt+Space', 'Ctrl+Esc', 'Ctrl+Shift+Esc', 'Ctrl+Alt+Delete'],
]
/** What browsers do with some keys, so that nobody gives one away without knowing it. */
const USES: Record<string, string> = {
  'Ctrl+A': 'select everything',
  'Ctrl+C': 'copy',
  'Ctrl+V': 'paste',
  'Ctrl+X': 'cut',
  'Ctrl+Z': 'undo',
  'Ctrl+Y': 'repeat what was undone',
  'Ctrl+B': 'make text bold',
  'Ctrl+I': 'make text italic',
  'Ctrl+U': 'show the source of the page',
  'Ctrl+D': 'save a bookmark',
  'Ctrl+E': 'search the web',
  'Ctrl+F': 'search in the page',
  'Ctrl+G': 'find the next match',
  'Ctrl+H': 'open the history',
  'Ctrl+J': 'open the downloads',
  'Ctrl+K': 'search the web',
  'Ctrl+L': 'go to the address',
  'Ctrl+O': 'open a file',
  'Ctrl+P': 'print',
  'Ctrl+R': 'reload the page',
  'Ctrl+S': 'save the page',
  'Ctrl+Enter': 'send a message on many sites',
  'Ctrl+Shift+A': 'search the open tabs',
  'Ctrl+Shift+B': 'show the bookmarks',
  'Ctrl+Shift+C': 'open the developer tools',
  'Ctrl+Shift+I': 'open the developer tools',
  'Ctrl+Shift+J': 'open the developer tools',
  'Ctrl+Shift+R': 'reload the page completely',
  'Ctrl+Shift+V': 'paste without formatting',
  'Ctrl+Shift+Delete': 'clear the browsing data',
  'Alt+D': 'go to the address',
  'Alt+F': 'open the menu of the browser',
  'Alt+Left': 'go back',
  'Alt+Right': 'go forward',
  'Alt+Home': 'go to the first page',
  F1: 'open the help',
  F3: 'search in the page',
  F5: 'reload the page',
  F6: 'go to the address',
  F7: 'browse with a cursor',
  F12: 'open the developer tools',
}
for (const digit of '123456789') USES[`Ctrl+${digit}`] = 'go to another tab'

/** Why these keys cannot be used, or null. `inChrome` are the keys that Chrome itself keeps for Party. */
export function refuseKeys(command: Command, keys: string, used: KeyMap, inChrome: KeyMap = {}): string | null {
  if (keys.includes('Win+')) return 'Windows keeps combinations with the Windows key for itself.'
  if (!/^(Ctrl|Alt)\+/.test(keys) && !/^(Shift\+)?F\d+$/.test(keys)) return 'Use Ctrl or Alt together with another key, or a function key.'
  if (/(^|\+)(Dead|Process|Unidentified|\w+Lock|ContextMenu)$/.test(keys)) return 'This key does something else on some keyboards. Choose another.'
  if (KEPT.includes(keys)) return 'Chrome or Windows keeps these keys for itself. Choose others.'
  const other = COMMANDS.find((row) => row.command !== command && used[row.command] === keys)
  if (other) return `“${other.label}” has these keys already.`
  const chromes = (Object.keys(inChrome) as Command[]).some((name) => name !== command && inChrome[name] === keys)
  return chromes ? 'Chrome uses these keys for Party already (see the list below). Choose others.' : null
}

/** What the keys do elsewhere, when the user chose them. Null when there is nothing to say. */
export function noteOnKeys(command: Command, keys: string | undefined): string | null {
  if (!keys || COMMANDS.find((row) => row.command === command)?.keys === keys) return null
  const use = USES[keys]
  if (use) return `Elsewhere these keys ${use}. Where Party's shortcuts work, they do this instead.`
  // AltGr counts as both.
  return /^Ctrl\+Alt\+(Shift\+)?.$/.test(keys) ? "On some keyboards these keys type a character. Where Party's shortcuts work, they no longer do." : null
}
