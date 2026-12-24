import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Text with the selection on it. The selection sweeps over it once, when it is first seen. */
export function Selected({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const [swept, setSwept] = useState(typeof IntersectionObserver === 'undefined')
  const text = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout>
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        seen.disconnect()
        timer = setTimeout(() => setSwept(true), delay)
      },
      { rootMargin: '0px 0px -12% 0px' },
    )
    seen.observe(text.current!)
    return () => {
      seen.disconnect()
      clearTimeout(timer)
    }
  }, [delay])
  return (
    <span ref={text} className="band" data-swept={swept}>
      {children}
    </span>
  )
}
