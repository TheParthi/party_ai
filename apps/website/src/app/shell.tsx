import { useEffect, useRef } from 'react'
import { WifiOff } from 'lucide-react'
import { Outlet, ScrollRestoration, useLocation, useNavigation } from 'react-router'
import { cn } from '@quickassist/ui/lib/utils'
import { useOnline } from '@/lib/use-media'
import { Footer } from './footer'
import { Header } from './header'

export function Shell() {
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
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="fixed top-2 left-2 z-50 -translate-y-24 rounded-control bg-ink px-4 py-2.5 font-medium text-frame focus:translate-y-0 print:hidden"
      >
        Skip to the page
      </a>
      <div
        aria-hidden
        className={cn(
          'fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-signal transition-transform duration-1000 ease-out',
          loading ? 'scale-x-75' : 'scale-x-0',
        )}
      />
      <Header />
      <Offline />
      <main ref={main} id="content" tabIndex={-1} aria-busy={loading || undefined} className="flex-1 outline-none">
        <Outlet />
      </main>
      <Footer />
      <ScrollRestoration />
    </div>
  )
}

function Offline() {
  const online = useOnline()
  return (
    <div role="status">
      {!online && (
        <p className="bg-under">
          <span className="page flex items-start gap-2.5 py-3">
            <WifiOff aria-hidden className="mt-1 size-4.5 shrink-0 text-warning" />
            You are offline. What is on this page stays; new information comes when you are connected again.
          </span>
        </p>
      )}
    </div>
  )
}
