/** Names a combination the way `src-tauri/src/keys.rs` reads it. */

const MODIFIERS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph']
const NAMES: Record<string, string> = {
  Escape: 'Esc',
  ' ': 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
}

type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>

/** `isComplete` is false while only Ctrl, Alt or Shift are down. */
export function readPress(event: Pressed) {
  const held = [event.metaKey && 'Win', event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift'].filter(Boolean)
  if (MODIFIERS.includes(event.key)) return { keys: held.join('+'), isComplete: false }
  // With Shift a digit is another character, and Alt can change a letter.
  const digit = event.code.match(/^Digit(\d)$/)?.[1]
  const letter = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : event.code.match(/^Key([A-Z])$/)?.[1]
  return { keys: [...held, digit ?? letter ?? NAMES[event.key] ?? event.key].join('+'), isComplete: true }
}
