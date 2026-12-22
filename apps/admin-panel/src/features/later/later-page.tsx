import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui/page'
import { EmptyState } from '@/components/ui/states'

/** Stands in for a page that is not built yet. The children say in one sentence what it will do. */
export function LaterPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="border-t">
        <EmptyState title="Coming in a future phase">{children}</EmptyState>
      </div>
    </>
  )
}
