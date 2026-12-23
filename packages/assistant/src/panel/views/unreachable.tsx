import { CircleAlert } from 'lucide-react'
import { Button } from '@ui/button'
import type { ApiError } from '@/api/client'
import { restoreSession } from '@/api/session'
import { ServerAddress } from './server-address'

/** Signed in before, but the server does not answer now. */
export function Unreachable({ error }: { error: ApiError }) {
  return (
    <main className="min-h-dvh bg-sheet">
      <div className="mx-auto flex max-w-md flex-col gap-6 px-5 py-6 min-[800px]:pt-24">
        <div role="alert" className="space-y-2">
          <h1 className="flex items-start gap-2 text-xl font-semibold">
            <CircleAlert aria-hidden className="mt-1 size-5 shrink-0 text-danger" />
            Your server does not answer
          </h1>
          <p className="text-sm text-muted">
            {error.status === 0
              ? 'It may be switched off, or your connection may be down. You stay signed in.'
              : `${error.message} You stay signed in.`}
          </p>
        </div>
        <Button variant="primary" onClick={() => void restoreSession()} className="w-full">
          Try again
        </Button>
        <div className="border-t pt-4">
          <ServerAddress hint="Changing the server signs you out." />
        </div>
      </div>
    </main>
  )
}
