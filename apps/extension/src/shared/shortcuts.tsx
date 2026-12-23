import { useEffect, useState } from 'react'

/** The names in scripts/manifest.mjs. */
export type Command = 'open-assistant' | 'capture-region' | 'ask-selection' | 'open-coding'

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

export function Keys({ children }: { children: string }) {
  return <kbd className="rounded-sm border border-control px-1 py-px font-sans text-xs whitespace-nowrap">{children}</kbd>
}
