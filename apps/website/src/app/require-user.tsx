import { Navigate, Outlet, useLocation } from 'react-router'
import { Problem } from '@/components/problem'
import { entrance } from '@/lib/return-path'
import { restoreSession, useSession } from '@/lib/session'
import { Splash } from './splash'

/** Lets people with an account through. The backend checks every request again; this only chooses the page. */
export function RequireUser() {
  const session = useSession()
  const location = useLocation()
  if (session.status === 'restoring') return <Splash />
  if (session.status === 'unreachable') {
    return (
      <div className="page py-20">
        <Problem title="Your account could not be opened" error={session.error} onRetry={() => void restoreSession()} />
      </div>
    )
  }
  if (session.status === 'signed-out') {
    // Somebody who signed out on purpose wants the first page, not the way back in.
    if (session.reason === 'signed-out') return <Navigate to="/" replace />
    return <Navigate to={entrance('/signin', location.pathname + location.search)} replace />
  }
  return <Outlet />
}
