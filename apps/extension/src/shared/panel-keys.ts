/** The shortcuts of the page also work while the panel has the keyboard. */
import { readPress } from '@/shared/press'
import { readKeys, type Command } from './commands'
import { sendToBackground } from './messages'
import { ownTab } from './panel'

export function followKeys() {
  let keys: Awaited<ReturnType<typeof readKeys>> = {}
  const read = () => void readKeys().then((found) => (keys = found))
  read()
  chrome.storage.local.onChanged.addListener(read)
  window.addEventListener('keydown', (event) => {
    const tabId = ownTab()
    if (event.defaultPrevented || event.repeat || tabId === null) return
    const pressed = readPress(event)
    const command = pressed.isComplete && (Object.keys(keys) as Command[]).find((name) => keys[name] === pressed.keys)
    if (!command) return
    event.preventDefault()
    // Closing itself needs nobody else.
    if (command === 'toggle-panel') window.close()
    else void sendToBackground({ type: 'command', command, tabId })
  })
}
