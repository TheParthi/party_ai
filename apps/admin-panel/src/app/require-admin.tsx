import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/ui/field'
import { ErrorState } from '@/components/ui/states'
import { restoreSession, signOut, useCurrentUser, useSession } from '@/lib/session'
import { useDocumentTitle } from '@/lib/use-document-title'
import { Brand } from './brand'
import { Splash } from './splash'

/** Lets administrators through. The backend checks every request again; this only chooses the screen. */
export function RequireAdmin() {
  const session = useSession()
  const location = useLocation()

  if (session.status === 'restoring') return <Splash />
  if (session.status === 'unreachable') {
    return (
      <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-4 p-6">
        <Brand />
        <ErrorState
          title="The console could not open"
          error={session.error}
          onRetry={() => void restoreSession()}
          className="py-0"
        />
      </main>
    )
  }
  if (session.status === 'signed-out') {
    // Someone who signed out on purpose starts at the overview next time.
    const from = session.reason === 'signed-out' ? undefined : location.pathname + location.search
    return <Navigate to="/login" replace state={{ from }} />
  }
  if (session.user.role === 'USER') return <AdministratorsOnly />
  return <Outlet />
}

function AdministratorsOnly() {
  const user = useCurrentUser()
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string>()
  useDocumentTitle('Administrators only')

  async function leave() {
    setPending(true)
    try {
      await signOut()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Sign out did not work. Try again.')
      setPending(false)
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center justify-items-start gap-4 p-6">
      <Brand />
      <h1 className="text-2xl font-semibold">This console is for administrators only</h1>
      <p>
        You are signed in as <strong className="font-semibold wrap-anywhere">{user.email}</strong>, which is a regular
        user account. Sign out and use an administrator account, or ask an administrator to change your role.
      </p>
      <FormError message={problem} />
      <Button variant="primary" pending={pending} onClick={leave}>
        Sign out
      </Button>
    </main>
  )
}
