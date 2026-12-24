/** A key that the user gave to Party does only that: neither the page nor the browser acts on it too. */
import { readPress } from '@/shared/press'
import type { Command, KeyMap } from '~/shared/commands'

/**
 * Chrome presses the element with this `accesskey` whatever becomes of the key, so it has none until the key is up.
 * Returns how to put it back.
 */
function hideAccessKey(letter: string) {
  const hidden = [...document.querySelectorAll('[accesskey]')].flatMap((element) => {
    const value = element.getAttribute('accesskey')!
    return value.toUpperCase() === letter ? [[element, value] as const] : []
  })
  for (const [element] of hidden) element.removeAttribute('accesskey')
  return () => {
    for (const [element, value] of hidden) element.setAttribute('accesskey', value)
  }
}

/** `keysNow` is empty where Party is off. A key that is held down runs its command once. */
export function followKeys(keysNow: () => KeyMap, run: (command: Command) => void) {
  /** By the place on the keyboard, because Alt or Ctrl may be let go first. */
  const held = new Map<string, () => void>()
  const stop = (event: KeyboardEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  function onKeyDown(event: KeyboardEvent) {
    // A script of the page cannot press a key for the user.
    if (!event.isTrusted) return
    if (event.repeat && held.has(event.code)) return stop(event)
    if (!event.ctrlKey && !event.altKey && !/^F\d+$/.test(event.key)) return
    const { keys, isComplete } = readPress(event)
    const all = keysNow()
    const command = isComplete && (Object.keys(all) as Command[]).find((name) => all[name] === keys)
    if (!command) return
    stop(event)
    if (event.repeat) return
    held.get(event.code)?.()
    held.set(event.code, event.altKey ? hideAccessKey(keys.split('+').at(-1)!) : () => undefined)
    run(command)
  }
  function onKeyUp(event: KeyboardEvent) {
    const restore = held.get(event.code)
    if (!restore || !event.isTrusted) return
    stop(event)
    held.delete(event.code)
    restore()
  }
  /** The key comes up elsewhere, for example in the panel that it has opened. */
  function forget() {
    for (const restore of held.values()) restore()
    held.clear()
  }
  window.addEventListener('keydown', onKeyDown, { capture: true })
  window.addEventListener('keyup', onKeyUp, { capture: true })
  window.addEventListener('blur', forget)
}
