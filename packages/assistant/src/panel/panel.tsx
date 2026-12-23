import type { ComponentType, ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { useSession } from '@/api/session'
import { queryClient } from './query'
import { Shell } from './shell'
import { SignIn } from './views/sign-in'
import { Unreachable } from './views/unreachable'

type PanelProps = {
  /** What a signed-in user sees. A program with room for more than a side panel brings its own. */
  Frame?: ComponentType
  children?: ReactNode
}

export function Panel({ Frame = Shell, children }: PanelProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <Screen Frame={Frame} />
      {children}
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

function Screen({ Frame }: { Frame: ComponentType }) {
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
      return <Frame />
  }
}
