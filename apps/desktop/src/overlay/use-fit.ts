import { useEffect, useRef, type PointerEvent } from 'react'
import { native } from '~/native'

/** Keeps the window exactly as large as what it shows, so that it covers nothing else on the screen. */
export function useFit() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = box.current!
    let last = ''
    const watcher = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect()
      const next = `${Math.ceil(width)}x${Math.ceil(height)}`
      if (!width || !height || next === last) return
      last = next
      void native.fitPanel(Math.ceil(width), Math.ceil(height))
    })
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [])
  return box
}

/** A hand that shakes a little still presses a button. */
const STILL = 5
const FIELDS = 'input,textarea,select,[role=slider],[data-grip]'

/** The bar can be moved by any part that is not a field. Buttons keep working: only a real movement moves it. */
export function useDrag() {
  const from = useRef<{ x: number; y: number } | null>(null)
  return {
    onPointerDown: (event: PointerEvent) => {
      from.current = event.button === 0 && !(event.target as Element).closest(FIELDS) ? { x: event.screenX, y: event.screenY } : null
    },
    onPointerMove: (event: PointerEvent) => {
      const start = from.current
      if (!start || event.buttons !== 1 || Math.hypot(event.screenX - start.x, event.screenY - start.y) < STILL) return
      from.current = null
      void native.dragPanel()
    },
    onPointerUp: () => {
      from.current = null
    },
  }
}
