import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { useSession } from '@/api/session'
import { queryClient } from './query'
import { Shell } from './shell'
import { SignIn } from './views/sign-in'
import { Unreachable } from './views/unreachable'

export function Panel() {
  return (
    <QueryClientProvider client={queryClient}>
      <Screen />
      <Toaster
        position="top-center"
        toastOptions={{
          unstyled: true,
          classNames: { toast: 'flex w-full items-center gap-2.5 rounded-control bg-ink px-4 py-3 font-sans text-sm text-sheet shadow-float' },
        }}
      />
    </QueryClientProvider>
  )
}

function Screen() {
  const session = useSession()
  switch (session.status) {
    case 'restoring':
      return (
        <main className="grid min-h-dvh place-content-center bg-sheet p-6">
          <p role="status" className="text-sm text-muted">
            Opening QuickAssist
          </p>
        </main>
      )
    case 'unreachable':
      return <Unreachable error={session.error} />
    case 'signed-out':
      return <SignIn expired={session.reason === 'expired'} />
    case 'signed-in':
      return <Shell />
  }
}
