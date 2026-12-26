/** Beside the form: why somebody is here, from the address they came with. */
import type { ReactNode } from 'react'
import { Keys } from '@/components/keys'
import { formatPrice, limitsInWords, periodOf } from '@quickassist/ui/lib/plans'
import { PRODUCTS, useSite, type PublicSite } from '../site/api'

function planIn(next: string, site?: PublicSite) {
  const id = new URL(next || '/', 'https://party.invalid').searchParams.get('plan')
  return id ? site?.products.flatMap(({ plans }) => plans).find((plan) => plan.id === id) : undefined
}

export function Reminder({ next }: { next: string }) {
  const site = useSite().data
  const plan = planIn(next, site)
  if (!plan) {
    return (
      <Beside title="One account for both">
        <ul className="space-y-5 text-lg">
          <Point keys="Alt+A">The extension answers text you select in Chrome and Edge.</Point>
          <Point keys="Ctrl+2">The Windows app answers what is on your screen, and in calls.</Point>
        </ul>
        <p className="text-muted">
          Your conversations are in both. Each product has a free plan, and you see here how much of it is left.
        </p>
      </Beside>
    )
  }
  return (
    <aside aria-label="The plan you chose" className="self-start lg:pt-4">
      <div className="bg-selection px-6 py-8 sm:px-9">
        <div className="flex flex-wrap items-start justify-between gap-x-6">
          <div>
            <h2 className="type-figure">{plan.name}</h2>
            <p className="mt-1">{PRODUCTS[plan.product].name}</p>
          </div>
          <p className="sm:text-right">
            <span className="block type-figure">{formatPrice(plan.price)}</span>
            {periodOf(plan)}
          </p>
        </div>
        <p className="mt-6 text-lg">{sentence(limitsInWords(plan))}.</p>
        <p className="mt-3 text-selection-muted">
          You confirm the order in the next step. Nothing is charged on this page.
        </p>
      </div>
    </aside>
  )
}

/** What the form beside it is for. */
export const Beside = ({ title, children }: { title: string; children: ReactNode }) => (
  <aside aria-label={title} className="self-start lg:pt-4">
    <div className="space-y-6 border-l border-rule pl-6 sm:pl-9">
      <h2 className="type-figure">{title}</h2>
      {children}
    </div>
  </aside>
)

function Point({ keys, children }: { keys: string; children: string }) {
  return (
    <li className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[6.5rem_1fr]">
      <Keys keys={keys} className="text-base" />
      <span>{children}</span>
    </li>
  )
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
