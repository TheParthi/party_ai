/** Questions and their answers, one below the other. On wide screens the list of questions stays at the left. */
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@quickassist/ui/lib/utils'

export type Part = { id: string; title: string; content: ReactNode }

type SectionsProps = {
  /** What the list is called for screen readers. */
  name: string
  parts: Part[]
  /** People refer to them by number. */
  numbered?: boolean
  /** Whole questions are set smaller than topics, and phones get them in a list that opens. */
  kind: 'topics' | 'questions'
  /** What stands above the first part, on the same edge. */
  children?: ReactNode
}

export function Sections({ name, parts, numbered, kind, children }: SectionsProps) {
  const isTopics = kind === 'topics'
  const List = numbered ? 'ol' : 'ul'
  const links = (className: string) => (
    <List className={cn('text-sm', className)}>
      {parts.map(({ id, title }, index) => (
        <li key={id} className={cn(numbered && 'grid grid-cols-[1.75rem_1fr] items-baseline')}>
          {numbered && (
            <span aria-hidden className="text-muted tabular-nums">
              {index + 1}
            </span>
          )}
          <a href={`#${id}`} className="link inline-block min-w-11 py-2.5">
            {title}
          </a>
        </li>
      ))}
    </List>
  )
  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[14rem_minmax(0,1fr)]">
      {children && <div className="lg:col-start-2">{children}</div>}
      <nav
        aria-label={name}
        className={cn(
          'self-start lg:sticky lg:top-8 lg:col-start-1 lg:row-start-1 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto print:hidden',
          children && 'lg:row-span-2',
          !isTopics && parts.length < FEW && 'max-lg:hidden',
        )}
      >
        {isTopics ? (
          links('flex flex-wrap gap-x-6 lg:flex-col')
        ) : (
          <>
            {links('max-lg:hidden')}
            {/* The line above the first part closes it. */}
            <details className="group -mb-12 border-t lg:hidden">
              <summary className="flex min-h-13 items-center justify-between text-lg font-medium">
                All {parts.length} questions
                <ChevronDown aria-hidden className="size-5 text-muted transition-transform group-open:rotate-180" />
              </summary>
              {links('pb-4')}
            </details>
          </>
        )}
      </nav>
      <div className={cn('min-w-0 lg:col-start-2', isTopics ? 'space-y-20' : 'space-y-12')}>
        {parts.map(({ id, title, content }, index) => (
          <section key={id} id={id} aria-label={title} className="scroll-mt-8 border-t pt-8">
            <h2 className={isTopics ? 'mb-8 type-figure' : 'mb-4 flex gap-3 text-2xl font-semibold'}>
              {numbered && <span className="text-muted tabular-nums">{index + 1}</span>} <span>{title}</span>
            </h2>
            {content}
          </section>
        ))}
      </div>
    </div>
  )
}

/** Below this number a phone does not need a list of what follows. */
const FEW = 5
