/** What signing up and signing in have in common: the way back, and the two columns. */
import type { ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { Splash } from '@/app/splash'
import { Problem } from '@/components/problem'
import { Selected } from '@/components/selected'
import { safePath } from '@/lib/return-path'
import { restoreSession, useSession } from '@/lib/session'
import { Reminder } from './reminder'

export function useNext() {
  const [params] = useSearchParams()
  const given = params.get('next')
  return { next: safePath(given), given: given ? safePath(given, '') : '' }
}

type EntranceProps = {
  title: string
  intro?: ReactNode
  children: ReactNode
  /** The other entrance. */
  other: ReactNode
}

export function Entrance({ title, intro, children, other }: EntranceProps) {
  const session = useSession()
  const { next, given } = useNext()
  if (session.status === 'signed-in') return <Navigate to={next} replace />
  if (session.status === 'restoring') return <Splash />
  if (session.status === 'unreachable') {
    return (
      <div className="page py-20">
        <Problem
          title="This page cannot be used at the moment"
          error={session.error}
          onRetry={() => void restoreSession()}
        />
      </div>
    )
  }
  return (
    <Columns title={title} aside={<Reminder next={given} />}>
      {intro}
      {children}
      <p>{other}</p>
    </Columns>
  )
}

type ColumnsProps = {
  title: string
  children: ReactNode
  aside: ReactNode
}

/** A form at the left edge, and beside it what it is for. */
export const Columns = ({ title, children, aside }: ColumnsProps) => (
  <div className="page grid gap-x-20 gap-y-14 pt-8 pb-24 md:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
    <div>
      <h1 className="type-question">
        <Selected>{title}</Selected>
      </h1>
      <div className="mt-8 max-w-md space-y-6 md:mt-12">{children}</div>
    </div>
    {aside}
  </div>
)
