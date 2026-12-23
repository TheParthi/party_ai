import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import { useDocumentTitle } from './lib/use-document-title'
import { cn } from './lib/utils'

type PageHeaderProps = {
  title: string
  description?: ReactNode
  /** The page's one primary button, or a status. */
  actions?: ReactNode
  /** A link to the list this page belongs to. */
  back?: { to: string; label: string }
}

export function PageHeader({ title, description, actions, back }: PageHeaderProps) {
  useDocumentTitle(title)
  return (
    <header className="space-y-3">
      {back && (
        <Link to={back.to} className="inline-flex items-center gap-1.5 py-1 text-sm pointer-coarse:py-3 text-muted hover:text-ink">
          <ArrowLeft aria-hidden className="size-4" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold wrap-anywhere">{title}</h1>
          {description && <p className="max-w-prose text-sm text-muted">{description}</p>}
        </div>
        {actions && <div className="flex min-h-9 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

type SectionProps = {
  title: string
  description?: ReactNode
  actions?: ReactNode
  /** On wide screens, put the title in a column of its own. For pages made of forms and facts. */
  split?: boolean
  children: ReactNode
  className?: string
}

/** A titled part of a page, set off by a rule above it. */
export function Section({ title, description, actions, split, children, className }: SectionProps) {
  return (
    <section
      aria-label={title}
      className={cn('border-t pt-5', split && 'lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-x-12', className)}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="max-w-prose text-sm text-muted">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

export type Fact = { label: string; value: ReactNode; note?: ReactNode }

/** Names and values, one per line. */
export function FactList({ facts, className }: { facts: Fact[]; className?: string }) {
  return (
    <dl className={cn('text-sm', className)}>
      {facts.map((fact) => (
        <div
          key={fact.label}
          className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-x-4 border-b py-2.5 last:border-0"
        >
          <dt className="text-muted">{fact.label}</dt>
          <dd className="min-w-0 wrap-anywhere">
            {fact.value}
            {fact.note && <span className="block text-xs text-muted">{fact.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
