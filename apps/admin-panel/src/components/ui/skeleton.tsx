import { cn } from '@/lib/utils'

/** Holds the place of content that is loading. Hidden from screen readers. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('h-4 animate-pulse rounded-sm bg-sunken', className)} />
}

/** Say what is loading, once, for people who cannot see the placeholders. */
export function LoadingNote({ children }: { children: string }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  )
}
