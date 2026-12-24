import { useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { Link, NavLink, useSearchParams } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { overlayClasses } from '@quickassist/ui/dialog'
import { cn } from '@quickassist/ui/lib/utils'
import { entrance, safePath } from '@/lib/return-path'
import { useSession } from '@/lib/session'
import { Brand } from './brand'

const LINKS = [
  { to: '/pricing', label: 'Prices' },
  { to: '/download', label: 'Download' },
  { to: '/help', label: 'Help' },
]

export function Header() {
  return (
    <header className="page relative z-30 flex h-18 items-center gap-8 print:hidden">
      <Link to="/" aria-label="Party, first page" className="-m-2 rounded-control p-2">
        <Brand />
      </Link>
      <nav aria-label="Main" className="hidden flex-1 gap-1 md:flex">
        {LINKS.map((link) => (
          <HeaderLink key={link.to} {...link} />
        ))}
      </nav>
      <div className="ml-auto hidden items-center gap-2 md:flex">
        <Person />
      </div>
      <MobileMenu />
    </header>
  )
}

function HeaderLink({
  to,
  label,
  className,
  onClick,
}: {
  to: string
  label: string
  className?: string
  onClick?: () => void
}) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          'flex h-11 items-center rounded-control px-3 hover:bg-moss',
          isActive && 'underline decoration-signal decoration-2 underline-offset-8',
          className,
        )
      }
    >
      {label}
    </NavLink>
  )
}

/** Nothing jumps while the session is being restored: the place is kept. */
function Person({ onNavigate, large }: { onNavigate?: () => void; large?: boolean }) {
  const session = useSession()
  const [params] = useSearchParams()
  // Somebody who changes from one entrance to the other still gets to where they wanted to go.
  const next = safePath(params.get('next'), '')
  if (session.status === 'restoring') return <span aria-hidden className="h-11 w-44" />
  if (session.status === 'signed-in') {
    return (
      <Button asChild className={cn('h-11 px-5', large && 'w-full')}>
        <Link to="/account" onClick={onNavigate}>
          Your account
        </Link>
      </Button>
    )
  }
  return (
    <>
      <HeaderLink
        to={entrance('/signin', next)}
        label="Sign in"
        onClick={onNavigate}
        className={cn(large && 'h-13 px-0 text-xl')}
      />
      <Button asChild className={cn('h-11 px-5', large && 'w-full')}>
        <Link to={entrance('/signup', next)} onClick={onNavigate}>
          Sign up
        </Link>
      </Button>
    </>
  )
}

function MobileMenu() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="ml-auto flex h-11 items-center gap-2 rounded-control px-3 font-medium hover:bg-moss md:hidden">
        <Menu aria-hidden className="size-5" />
        Menu
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClasses} />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-0 z-50 max-h-dvh animate-fade-in overflow-y-auto bg-moss pb-6 shadow-float outline-none"
        >
          <div className="page flex h-18 items-center justify-between">
            <Dialog.Title asChild>
              <div>
                <Brand />
                <span className="sr-only">menu</span>
              </div>
            </Dialog.Title>
            <Dialog.Close className="flex h-11 items-center gap-2 rounded-control px-3 font-medium">
              <X aria-hidden className="size-5" />
              Close
            </Dialog.Close>
          </div>
          <nav aria-label="Main" className="page flex flex-col">
            {LINKS.map((link) => (
              <HeaderLink key={link.to} {...link} onClick={close} className="h-13 px-0 text-xl" />
            ))}
            <Person large onNavigate={close} />
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
