import type { ReactNode, Ref } from 'react'
import { X } from 'lucide-react'
import { cn } from '@quickassist/ui/lib/utils'

type AnswerBoxProps = {
  title: string
  /** It is still being written. */
  busy?: boolean
  onClose?: () => void
  foot?: ReactNode
  children: ReactNode
  className?: string
  ref?: Ref<HTMLElement>
}

/** The box the extension opens below selected text, in the colours of the site. */
export function AnswerBox({ title, busy, onClose, foot, children, className, ref }: AnswerBoxProps) {
  return (
    <section
      ref={ref}
      aria-label={`Party: ${title}`}
      aria-busy={busy || undefined}
      className={cn(
        'animate-open-below overflow-hidden rounded-[14px] border border-control/60 bg-sheet font-sans text-ink shadow-float',
        className,
      )}
    >
      <header className="flex h-11 items-center gap-2 border-b pl-3.5">
        <img src="/favicon.svg" alt="" width={18} height={18} className="size-4.5" />
        <h3 className="flex-1 text-sm font-semibold">{title}</h3>
        {onClose && (
          <button
            type="button"
            aria-label="Close the answer"
            onClick={onClose}
            className="grid size-11 place-items-center text-muted hover:text-ink focus-visible:-outline-offset-4"
          >
            <X aria-hidden className="size-4.5" />
          </button>
        )}
      </header>
      {children}
      {foot && <footer className="border-t px-3.5 py-2 text-xs text-muted">{foot}</footer>}
    </section>
  )
}
