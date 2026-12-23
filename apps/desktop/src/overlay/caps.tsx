/** The keys of an action, drawn as on a keyboard. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { CornerDownLeft } from 'lucide-react'
import { native, onShortcuts, type Action, type Shortcuts } from '~/native'

const Current = createContext<Shortcuts | null>(null)

export function KeysProvider({ children }: { children: ReactNode }) {
  const [shortcuts, setShortcuts] = useState<Shortcuts | null>(null)
  useEffect(() => {
    void native.shortcuts().then(setShortcuts, () => undefined)
    return onShortcuts(setShortcuts)
  }, [])
  return <Current value={shortcuts}>{children}</Current>
}

export const useShortcutsOn = () => useContext(Current)?.on ?? false

/** Null when pressing them would do nothing: turned off, removed, or taken by another program. */
export function useKeysOf(action: Action) {
  const shortcuts = useContext(Current)
  const row = shortcuts?.actions.find((one) => one.action === action)
  return shortcuts?.on && row?.enabled && !row.problem ? row.keys : null
}

export function Caps({ keys }: { keys: string | null }) {
  if (!keys) return null
  return (
    <kbd className="caps" aria-label={keys}>
      {keys.split('+').map((key) => (
        <span key={key} aria-hidden>
          {key === 'Enter' ? <CornerDownLeft /> : key}
        </span>
      ))}
    </kbd>
  )
}
export const CapsOf = ({ action }: { action: Action }) => <Caps keys={useKeysOf(action)} />
