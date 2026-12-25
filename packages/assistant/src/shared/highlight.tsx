import { cn } from '@ui/lib/utils'

/** Text taken from a page, marked the way a pen would do it. Shows the first lines only. */
export function Highlight({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn('line-clamp-3 text-sm leading-6 wrap-anywhere text-signal-ink', className)}>
      <mark className="bg-signal box-decoration-clone px-1 py-0.5 text-signal-ink">{text.slice(0, 400)}</mark>
    </span>
  )
}
