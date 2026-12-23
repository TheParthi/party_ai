import type { ReactNode } from 'react'

/** One way to get here, for the platform's list. */
export function Way({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 border-t py-2">
      <dt className="font-medium">{name}</dt>
      <dd className="text-pretty text-muted">{children}</dd>
    </div>
  )
}
