/** Settings of this computer, the same in every window. */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { native, newest, onSettings, onShortcuts, type Settings, type SettingsChange, type Shortcuts } from './native'

let current: Settings | null = null
const listeners = new Set<() => void>()

function show(settings: Settings) {
  current = newest(current, settings)
  for (const listener of listeners) listener()
}

/** Call once, before the first page is drawn. */
export async function loadSettings() {
  current = null
  onSettings(show)
  show(await native.settings())
}

export async function changeSettings(change: SettingsChange) {
  try {
    show(await native.changeSettings(change))
  } catch (problem) {
    toast.error(String(problem))
  }
}

export function useSettings(): Settings {
  const settings = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => current,
  )
  if (!settings) throw new Error('loadSettings has not finished')
  return settings
}

/** The keys as the program has them, null until it has said so, and how to show its answer to a change. */
export function useShortcuts() {
  const [shortcuts, setShortcuts] = useState<Shortcuts | null>(null)
  const show = useCallback((next: Shortcuts) => setShortcuts((now) => newest(now, next)), [])
  useEffect(() => onShortcuts(show), [show])
  return [shortcuts, show] as const
}
