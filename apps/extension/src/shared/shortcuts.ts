import { useEffect, useState } from 'react'
import { readKeys, type Command, type KeyMap } from './commands'

/** The keys that work on pages where the bar is on. Null until they have been read. */
export function useKeys() {
  const [keys, setKeys] = useState<KeyMap | null>(null)
  useEffect(() => {
    const read = () => void readKeys().then(setKeys)
    read()
    chrome.storage.local.onChanged.addListener(read)
    return () => chrome.storage.local.onChanged.removeListener(read)
  }, [])
  return keys
}

/** The keys Chrome itself uses, on every page. Empty until Chrome has answered. */
export function useShortcuts() {
  const [keys, setKeys] = useState<Partial<Record<Command, string>>>({})
  useEffect(() => {
    const read = () =>
      void chrome.commands.getAll().then((all) => setKeys(Object.fromEntries(all.map(({ name, shortcut }) => [name, shortcut ?? '']))))
    read()
    // The user may come back from Chrome's own page for shortcuts.
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [])
  return keys
}
