/** Whether the server answers. Every request shows it, and a small one asks when there has been none for a while. */
import { useSyncExternalStore } from 'react'
import { getBackendUrl } from '@/api/session'
import { queryClient } from '@/panel/query'
import { transport } from './transport'

export type Connection = 'unknown' | 'online' | 'offline'

const QUIET = 60_000
const LONGEST_WAIT = 30_000
let state: Connection = 'unknown'
let failures = 0
let timer = 0
const listeners = new Set<() => void>()

function next() {
  window.clearTimeout(timer)
  // Soon at first, then less and less often.
  const wait = state === 'offline' ? Math.min(LONGEST_WAIT, 2_000 * 2 ** Math.min(failures, 4)) : QUIET
  timer = window.setTimeout(() => (document.hidden ? next() : void checkConnection()), wait)
}

function note(answered: boolean) {
  const before = state
  state = answered ? 'online' : 'offline'
  failures = answered ? 0 : failures + 1
  next()
  if (state === before) return
  // What could not be loaded meanwhile is read again.
  if (before === 'offline') void queryClient.invalidateQueries()
  for (const listener of listeners) listener()
}

/** Any answer counts, also one that refuses: the server is there. */
export async function watchedTransport(url: string, init: RequestInit) {
  try {
    const response = await transport(url, init)
    note(true)
    return response
  } catch (error) {
    if (!init.signal?.aborted) note(false)
    throw error
  }
}

export async function checkConnection() {
  const signal = AbortSignal.timeout(8_000)
  try {
    const response = await transport(`${getBackendUrl()}/api/v1/health`, { signal })
    await response.body?.cancel()
    note(true)
  } catch {
    note(false)
  }
  return state === 'online'
}

/** Looks again at once when the user comes back to the window. */
export function watchConnection() {
  document.addEventListener('visibilitychange', () => !document.hidden && state !== 'unknown' && void checkConnection())
  window.addEventListener('online', () => void checkConnection())
}

export const useConnection = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => state,
  )

/** Tests only. */
export function resetConnection() {
  window.clearTimeout(timer)
  state = 'unknown'
  failures = 0
}
