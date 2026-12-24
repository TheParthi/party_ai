import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { useSite } from '@/features/site/api'
import { useSession } from '@/lib/session'

/** The one main action of the public pages. It says what happens for this visitor. */
export function StartButton() {
  const session = useSession()
  const closed = useSite().data?.signup_enabled === false
  const [to, label] =
    session.status === 'signed-in'
      ? ['/account', 'Open your account']
      : closed
        ? ['/signin', 'Sign in']
        : ['/signup', 'Make a free account']
  return (
    <Button asChild variant="primary" className="h-13 px-6 text-base">
      <Link to={to}>{label}</Link>
    </Button>
  )
}
