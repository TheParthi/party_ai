/** Before somebody has signed in. */
import { useState, type ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import type { ApiError } from '@/api/client'
import { getBackendUrl, restoreSession } from '@/api/session'
import { NoAccount } from '@/panel/views/no-account'
import { ServerAddress } from '@/panel/views/server-address'
import { SignInForm } from '@/panel/views/sign-in'
import { Notice } from '@ui/states'
import logo from '../../src-tauri/icons/128x128.png'
import { hide } from './actions'
import { useDrag } from './use-fit'

type Step = 'start' | 'log-in' | 'server'

export function SignInCard({ expired }: { expired: boolean }) {
  const [step, setStep] = useState<Step>(expired ? 'log-in' : 'start')
  if (step === 'log-in') {
    return (
      <Card onBack={expired ? undefined : () => setStep('start')} small>
        {expired && (
          <Notice tone="warning" className="mb-4">
            <span role="status">Your session ended. Log in again to go on where you were.</span>
          </Notice>
        )}
        <SignInForm action="Log in" />
      </Card>
    )
  }
  if (step === 'server') {
    return (
      <Card onBack={() => setStep('start')} small>
        <ServerAddress hint="Your administrator can tell you." />
      </Card>
    )
  }
  return (
    <Card about="Sign in to continue">
      <div className="space-y-2.5">
        <button type="button" className="off-white h-11! w-full rounded-[9px]! text-[15px]!" onClick={() => setStep('log-in')}>
          Log in
        </button>
        <button type="button" className="row plain min-h-11! justify-center font-semibold" onClick={() => setStep('server')}>
          <span className="truncate text-[15px]">Server: {new URL(getBackendUrl()).host}</span>
        </button>
      </div>
      <NoAccount className="pt-4 text-center text-sm text-muted" />
    </Card>
  )
}

export function UnreachableCard({ error }: { error: ApiError }) {
  return (
    <Card about="Your server does not answer">
      <p role="alert" className="pb-4 text-center text-sm text-pretty text-muted">
        {error.status === 0 ? 'It may be switched off, or your connection may be down.' : error.message} You stay signed in.
      </p>
      <button type="button" className="off-white h-11! w-full rounded-[9px]! text-[15px]!" onClick={() => void restoreSession()}>
        Try again
      </button>
      <div className="pt-5">
        <ServerAddress hint="Changing the server signs you out." />
      </div>
    </Card>
  )
}

function Card({ about, onBack, small, children }: { about?: string; onBack?: () => void; small?: boolean; children: ReactNode }) {
  return (
    <main className="glass card relative w-[440px]" {...useDrag()}>
      <div className="absolute inset-x-3 top-3 flex justify-between">
        {onBack ? (
          <button type="button" className="round" aria-label="Back" title="Back" onClick={onBack}>
            <ChevronLeft aria-hidden />
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="round" aria-label="Hide Party" title="Hide. The icon beside the clock brings it back" onClick={hide}>
          <X aria-hidden />
        </button>
      </div>
      <div className={small ? 'px-8 pt-14 pb-9' : 'px-8 pt-28 pb-24'}>
        <img src={logo} alt="" width={small ? 44 : 58} height={small ? 44 : 58} className="mx-auto" draggable={false} />
        <h1 className={small ? 'pt-2 pb-5 text-center text-lg font-semibold' : 'pt-4 text-center text-xl font-semibold'}>Party</h1>
        {about && <p className="pt-1 pb-6 text-center text-sm">{about}</p>}
        {children}
      </div>
    </main>
  )
}
