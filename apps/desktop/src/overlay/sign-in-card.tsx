/** Before somebody has signed in. */
import { useState, type ReactNode } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { FormError } from '@ui/field'
import { GoogleButton } from '@ui/google-button'
import type { ApiError } from '@/api/client'
import { getBackendUrl, restoreSession } from '@/api/session'
import { useOffersGoogle, useWebsiteSignIn } from '@/panel/views/google-sign-in'
import { NoAccount } from '@/panel/views/no-account'
import { ServerAddress } from '@/panel/views/server-address'
import { OrWithPassword, SignInForm } from '@/panel/views/sign-in'
import { Notice } from '@ui/states'
import logo from '../../src-tauri/icons/128x128.png'
import { hide } from './actions'
import { Chip } from './pill'
import { useDrag } from './use-fit'

type Step = 'start' | 'log-in' | 'server'

export function SignInCard({ expired }: { expired: boolean }) {
  const [step, setStep] = useState<Step>(expired ? 'log-in' : 'start')
  const { waiting, problem, start, cancel } = useWebsiteSignIn()
  const google = useOffersGoogle() && (
    <>
      <FormError message={problem} />
      <GoogleButton className={step === 'start' ? `${GOOGLE} rounded-xl` : GOOGLE} onClick={start} />
    </>
  )
  if (waiting) return <InBrowser code={waiting.code} onCancel={cancel} />
  if (step === 'log-in') {
    return (
      <Card onBack={expired ? undefined : () => setStep('start')} small>
        {expired && (
          <Notice tone="warning" className="mb-4">
            <span role="status">Your session ended. Log in again to go on where you were.</span>
          </Notice>
        )}
        {google && (
          <div className="space-y-4 pb-4">
            {google}
            <OrWithPassword />
          </div>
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
        {google}
        <button type="button" className={google ? 'row plain min-h-11! justify-center text-[15px] font-semibold' : 'off-white h-11! w-full rounded-[9px]! text-[15px]!'} onClick={() => setStep('log-in')}>
          {google ? 'Log in with email' : 'Log in'}
        </button>
        <button type="button" className="row plain min-h-11! justify-center font-semibold" onClick={() => setStep('server')}>
          <span className="truncate text-[15px]">Server: {new URL(getBackendUrl()).host}</span>
        </button>
      </div>
      <NoAccount className="pt-4 text-center text-sm text-muted" />
    </Card>
  )
}

/** One of Google's own two looks: the one that stands out here, as every main button of the bar does. */
const GOOGLE =
  'border-[#8e918f] bg-[#131314] text-[15px] text-[#e3e3e3] hover:bg-[#242426] active:bg-[#2e2e30] dark:border-[#747775] dark:bg-[#ffffff] dark:text-[#1f1f1f] dark:hover:bg-[#f2f2f2] dark:active:bg-[#e8e8e8]'

/** Small, because the page to sign in on is in the middle of the screen now, and the bar lies over everything. */
function InBrowser({ code, onCancel }: { code: string | null; onCancel: () => void }) {
  return (
    <div role="group" aria-label="Party" className="glass pill pl-4!" {...useDrag()}>
      <span aria-hidden className="light" data-is="busy" />
      <div role="status" className="flex items-center gap-4 pr-2">
        <p className="lines text-[15px] font-semibold">
          Go on in your browser <span className="left">{code ? 'The page there shows the same code' : 'Opening the page'}</span>
        </p>
        {code && <strong className="text-base font-semibold tracking-wider">{code}</strong>}
      </div>
      <Chip onClick={onCancel}>Cancel</Chip>
    </div>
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
