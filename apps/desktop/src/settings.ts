/** Settings of this computer, the same in every window. */
import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { native, onSettings, type Settings, type SettingsChange } from './native'

let current: Settings | null = null
const listeners = new Set<() => void>()

function show(settings: Settings) {
  current = settings
  for (const listener of listeners) listener()
}

/** Call once, before the first page is drawn. */
export async function loadSettings() {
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
