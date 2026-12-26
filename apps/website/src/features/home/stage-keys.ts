/** Several demos on one page listen for the same keys. The one that takes up most of the window gets them. */
import { useEffect, useEffectEvent, type RefObject } from 'react'

/** `key` is a letter pressed with Alt ("X") or with Alt and Shift ("Shift+X"), or Escape. Returns whether the demo used it. */
type OnKey = (key: string) => boolean
const stages = new Map<HTMLElement, OnKey>()
/** The key that a demo has used and that may still be down. */
let held = ''

function visibleHeight(element: HTMLElement) {
  const { top, bottom } = element.getBoundingClientRect()
  return Math.min(bottom, window.innerHeight) - Math.max(top, 0)
}

/** A key that a demo uses does only that. Otherwise Alt and a letter would also open a menu of the browser. */
function listen(event: KeyboardEvent) {
  const letter = event.altKey && !event.ctrlKey && !event.metaKey && /^Key([A-Z])$/.exec(event.code)?.[1]
  const key = letter ? (event.shiftKey ? 'Shift+' : '') + letter : event.key === 'Escape' ? 'Escape' : null
  if (event.repeat) return void (event.code === held && event.preventDefault())
  held = ''
  if (!key) return
  const [stage] = [...stages.keys()].sort((a, b) => visibleHeight(b) - visibleHeight(a))
  if (!stage || visibleHeight(stage) < 0 || !stages.get(stage)!(key)) return
  event.preventDefault()
  held = event.code
}

export function useStageKeys(stage: RefObject<HTMLElement | null>, onKey: OnKey) {
  const handle = useEffectEvent(onKey)
  useEffect(() => {
    const element = stage.current!
    if (stages.size === 0) window.addEventListener('keydown', listen)
    stages.set(element, (key) => handle(key))
    return () => {
      stages.delete(element)
      if (stages.size === 0) window.removeEventListener('keydown', listen)
    }
  }, [stage])
}
