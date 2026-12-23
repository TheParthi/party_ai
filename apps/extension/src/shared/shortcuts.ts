import { useEffect, useState } from 'react'

/** The names in scripts/manifest.mjs. */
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
  | 'stop-answer'
  | 'clear-conversation'

/** The keys Chrome uses now, or "" for a command without any. Empty until Chrome has answered. */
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
