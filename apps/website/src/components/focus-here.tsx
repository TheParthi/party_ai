import { useEffect, useRef, type ReactNode } from 'react'

/** Takes the place of what was there before, a sent form for example. Screen readers read it, and Tab goes on from it. */
export function FocusHere({ children, className }: { children: ReactNode; className?: string }) {
  const here = useRef<HTMLDivElement>(null)
  useEffect(() => here.current?.focus({ preventScroll: true }), [])
  return (
    <div ref={here} tabIndex={-1} className={className}>
      {children}
    </div>
  )
}
