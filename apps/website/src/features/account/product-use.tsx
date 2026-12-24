/** One product of the account: the plan, and what is left of each kind. */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatDay } from '@quickassist/ui/lib/format'
import { cn } from '@quickassist/ui/lib/utils'
import { PRODUCTS } from '../site/api'
import { extraInWords, forecastOf, isLow, isUsedUp, KIND_NAMES, KINDS, leftOf, readingOf, usedInWords } from './amounts'
import type { Access, Allowance } from './api'
import { Gauge } from './gauge'

export function ProductUse({ access }: { access: Access }) {
  const { product, allowances } = access
  const { title, text } = planOf(access)
  return (
    <section
      aria-label={PRODUCTS[product].name}
      className="grid gap-x-10 gap-y-9 border-t py-10 md:py-12 xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]"
    >
      <div>
        <h2 className="type-figure">{PRODUCTS[product].name}</h2>
        <p className="mt-3 text-lg font-medium">{title}</p>
        <p className="text-muted">{text}</p>
        {['FREE', 'PAID', 'NONE'].includes(access.source) && (
          <Link to="/pricing" className="link mt-2 inline-flex min-h-11 items-center">
            {access.source === 'PAID' ? 'Renew or change' : 'Choose a plan'}
          </Link>
        )}
      </div>
      {access.source === 'NONE' ? (
        <p className="max-w-md text-lg">Without a plan this product does not answer. Choose one to start.</p>
      ) : (
        <div className="grid gap-x-10 gap-y-10 md:grid-cols-3">
          {KINDS.map((kind) => {
            const allowance = allowances.find((one) => one.kind === kind)
            return allowance && <Left key={kind} allowance={allowance} access={access} />
          })}
        </div>
      )}
    </section>
  )
}

function planOf({ source, plan_name, renews_at, ends_at, allowances }: Access): { title: string; text: ReactNode } {
  const isLimited = allowances.some(({ limit }) => limit !== null)
  const until = ends_at ? `Runs until ${formatDay(ends_at)}` : null
  switch (source) {
    case 'ADMINISTRATOR':
      return { title: 'Administrator', text: 'Your account has no limits.' }
    case 'FREE_FOR_ALL':
      return { title: 'Free for everybody', text: 'At the moment nobody has a limit here.' }
    case 'GIVEN':
      return {
        title: 'Without limits',
        text: ['Given to you by an administrator', until].filter(Boolean).join('. ') + '.',
      }
    case 'PAID':
      return { title: `${plan_name} plan`, text: until && `${until}.` }
    case 'NONE':
      return { title: 'No plan', text: 'There is no free plan at the moment.' }
    case 'FREE':
      return {
        title: `${plan_name ?? 'Free'} plan`,
        text: isLimited && renews_at && `Starts again on ${formatDay(renews_at)}.`,
      }
  }
}

function Left({ allowance, access }: { allowance: Allowance; access: Access }) {
  const { kind, limit } = allowance
  const extra = extraInWords(allowance)
  const left = leftOf(allowance)
  const until = forecastOf(allowance, access)
  const reading =
    left === null ? { figure: 'No limit', unit: `for ${KIND_NAMES[kind].title.toLowerCase()}` } : readingOf(allowance)
  return (
    <div className="flex flex-col gap-4">
      <p>
        <span
          className={cn(
            'block',
            left === null ? 'type-figure py-[0.22em]' : 'type-count',
            isUsedUp(allowance) && 'text-danger',
            isLow(allowance) && 'text-warning',
          )}
        >
          {reading.figure}
        </span>
        <span className="mt-1 block text-lg">
          {reading.unit}
          {left !== null && ' left'}
        </span>
      </p>
      <Gauge allowance={allowance} />
      <p className="text-sm text-muted">
        {limit === 0 ? 'Not part of this plan' : usedInWords(allowance)}
        {extra && `, ${extra}`}
        {until && <span className="block text-ink">At this pace used up on {formatDay(until)}</span>}
      </p>
    </div>
  )
}
