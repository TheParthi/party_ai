/** What the bar of the demo is doing, and the clock of the call. */
import { useEffect, useState } from 'react'
import { useReducedMotion } from '@/lib/use-media'
import { END } from './call'

export type Mode = 'rest' | 'reading' | 'captured' | 'asking' | 'listening' | 'paused' | 'heard'
const TICK = 100
const READING = 1_100

export function useDesktop() {
  const still = useReducedMotion()
  const [mode, setMode] = useState<Mode>('rest')
  const [time, setTime] = useState(0)

  useEffect(() => {
    if (mode !== 'reading') return
    const timer = setTimeout(() => setMode('captured'), still ? 0 : READING)
    return () => clearTimeout(timer)
  }, [mode, still])

  useEffect(() => {
    if (mode !== 'listening') return
    const timer = setInterval(() => setTime((now) => Math.min(now + TICK, END)), TICK)
    return () => clearInterval(timer)
  }, [mode])
  if (mode === 'listening' && time >= END) setMode('heard')

  return {
    mode,
    time,
    capture: () => setMode('reading'),
    listen: () => setMode('asking'),
    start: () => {
      // Without motion the whole call is there at once.
      setTime(still ? END : 0)
      setMode('listening')
    },
    pause: () => setMode(mode === 'paused' ? 'listening' : 'paused'),
    stop: () => setMode('heard'),
    close: () => setMode('rest'),
  }
}
export type Desktop = ReturnType<typeof useDesktop>
