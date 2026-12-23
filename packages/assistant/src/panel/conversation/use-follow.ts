import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Closer to the end than this counts as being there. */
const NEAR = 24

/**
 * Keeps the end of a growing list in view until the reader scrolls up, and again once they come back down.
 * `newest` starts following when it changes, `oldest` keeps the place when messages are added above.
 */
export function useFollow(newest: string | undefined, oldest: string | undefined) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const lastTop = useRef(0)
  const fromEnd = useRef<number | null>(null)
  const [away, setAway] = useState(false)

  const toEnd = useCallback(() => {
    following.current = true
    // The scroll event that follows updates `away`.
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [])

  useEffect(() => {
    const element = box.current!
    const scrolled = () => {
      const { scrollTop, scrollHeight, clientHeight } = element
      // Only a move upwards is the reader's; the text growing below also puts the end out of view.
      if (scrollHeight - scrollTop - clientHeight < NEAR) following.current = true
      else if (scrollTop < lastTop.current) following.current = false
      lastTop.current = scrollTop
      setAway(!following.current)
    }
    const sizes = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight
    })
    element.addEventListener('scroll', scrolled, { passive: true })
    sizes.observe(element)
    sizes.observe(content.current!)
    return () => {
      element.removeEventListener('scroll', scrolled)
      sizes.disconnect()
    }
  }, [])

  useLayoutEffect(toEnd, [toEnd, newest])

  useLayoutEffect(() => {
    if (fromEnd.current === null) return
    box.current!.scrollTop = box.current!.scrollHeight - fromEnd.current
    fromEnd.current = null
  }, [oldest])

  /** Call just before older messages are added. */
  const keepPlace = useCallback(() => {
    fromEnd.current = box.current!.scrollHeight - box.current!.scrollTop
  }, [])

  return { box, content, away, toEnd, keepPlace }
}
