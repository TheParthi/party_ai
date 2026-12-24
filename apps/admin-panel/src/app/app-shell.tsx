import { useEffect, useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { NavLink, Outlet, ScrollRestoration, useLocation, useNavigation } from 'react-router'
import { overlayClasses } from '@/components/ui/dialog'
import { Notice } from '@/components/ui/states'
import { useOverview } from '@/features/overview/api'
import { useWaitingOrders } from '@/features/plans/api'
import { cn } from '@/lib/utils'
import { AccountMenu } from './account-menu'
import { Brand } from './brand'
import { NAVIGATION } from './navigation'

export function AppShell() {
  const { pathname } = useLocation()
  const loading = useNavigation().state === 'loading'
  const main = useRef<HTMLElement>(null)
  const shownPath = useRef(pathname)

  // A new page starts at its top for keyboard and screen reader users too.
  useEffect(() => {
    if (shownPath.current === pathname) return
    shownPath.current = pathname
    main.current?.focus({ preventScroll: true })
  }, [pathname])

  return (
    <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a
        href="#content"
        className="fixed top-2 left-2 z-50 -translate-y-20 rounded-control bg-ink px-4 py-2 text-sm font-medium text-sheet focus:translate-y-0"
      >
        Skip to the page
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col lg:flex">
        <Brand className="px-6 pt-6 pb-5" />
        <Navigation />
        <div className="p-3">
          <AccountMenu />
        </div>
      </aside>
      <MobileBar />
      <main
        ref={main}
        id="content"
        tabIndex={-1}
        aria-busy={loading || undefined}
        className="min-h-[calc(100dvh-3.5rem)] bg-sheet px-4 py-6 outline-none sm:px-8 lg:min-h-dvh lg:px-10 lg:py-8"
      >
        <div className="max-w-[75rem] space-y-8">
          <AiOffNotice />
          <Outlet />
        </div>
      </main>
      <ScrollRestoration />
    </div>
  )
}

function AiOffNotice() {
  const { data } = useOverview()
  if (!data || data.ai_enabled) return null
  return (
    <Notice tone="warning">
      <strong className="font-semibold">AI requests are turned off.</strong> The assistant refuses every new request
      until an administrator turns them on again.
    </Notice>
  )
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const waiting = useWaitingOrders()
  return (
    <nav aria-label="Main" className="min-h-0 flex-1 space-y-4 overflow-y-auto py-1 pl-3">
      {NAVIGATION.map((group, index) => (
        <ul key={index} className="space-y-0.5">
          {group.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={to === '/'}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center gap-3 rounded-l-control px-3 text-sm focus-visible:-outline-offset-2 max-lg:h-11 pointer-coarse:h-11',
                    isActive ? 'bg-sheet font-semibold text-ink' : 'text-muted hover:bg-sheet/50 hover:text-ink',
                  )
                }
              >
                <Icon aria-hidden className="size-4.5 shrink-0" />
                {label}
                {to === '/orders' && waiting > 0 && (
                  <span className="ml-auto rounded-full bg-signal px-2 text-xs leading-5 font-semibold text-signal-ink tabular-nums">
                    <span aria-hidden>{waiting}</span>
                    <span className="sr-only">{`, ${waiting} waiting`}</span>
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      ))}
    </nav>
  )
}

function MobileBar() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-frame pr-2 pl-4 lg:hidden">
        <Brand />
        <Dialog.Trigger className="flex h-11 items-center gap-2 rounded-control px-3 text-sm font-medium hover:bg-sheet/60">
          <Menu aria-hidden className="size-5" />
          Menu
        </Dialog.Trigger>
      </header>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClasses} />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-3rem))] animate-fade-in flex-col bg-frame shadow-float outline-none"
        >
          <div className="flex h-14 items-center justify-between pr-1.5 pl-4">
            <Dialog.Title asChild>
              <div>
                <Brand />
                <span className="sr-only">menu</span>
              </div>
            </Dialog.Title>
            <Dialog.Close aria-label="Close menu" className="grid size-11 place-items-center rounded-control">
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          <Navigation onNavigate={() => setOpen(false)} />
          <div className="p-3">
            <AccountMenu />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
