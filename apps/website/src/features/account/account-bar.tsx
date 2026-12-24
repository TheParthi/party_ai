import { useMutation } from '@tanstack/react-query'
import { NavLink } from 'react-router'
import { FormError } from '@quickassist/ui/field'
import { cn } from '@quickassist/ui/lib/utils'
import { reasonOf } from '@/lib/reason'
import { signOut } from '@/lib/session'

const tab = ({ isActive }: { isActive: boolean }) =>
  cn('flex min-h-11 min-w-11 items-center', isActive ? 'font-semibold' : 'text-muted hover:text-ink')

/** Who is signed in, and the two pages of the account. */
export function AccountBar({ name }: { name: string }) {
  const leaving = useMutation({ mutationFn: signOut })
  return (
    <div className="border-y">
      <div className="flex flex-wrap items-center gap-x-7">
        <p className="mr-auto min-w-0 truncate py-2.5 max-sm:w-full max-sm:border-b">{name}</p>
        <nav aria-label="Your account" className="flex gap-x-7">
          <NavLink end to="/account" className={tab}>
            Plans
          </NavLink>
          <NavLink to="/account/settings" className={tab}>
            Settings
          </NavLink>
        </nav>
        <button
          type="button"
          disabled={leaving.isPending}
          onClick={() => leaving.mutate()}
          className="flex min-h-11 items-center text-muted hover:text-ink"
        >
          {leaving.isPending ? 'Signing out' : 'Sign out'}
        </button>
      </div>
      {leaving.error && (
        <div className="pb-3">
          <FormError message={reasonOf(leaving.error)} />
        </div>
      )}
    </div>
  )
}
