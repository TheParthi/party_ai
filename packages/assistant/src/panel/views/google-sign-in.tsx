/** Signing in through the website, where Google and every other way is offered. Nothing where that is not possible. */
import { useEffect, useRef, useState } from 'react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { FormError } from '@ui/field'
import { GoogleButton } from '@ui/google-button'
import { ApiError } from '@/api/client'
import { signInWithBrowser } from '@/api/session'
import { usePublicSite } from '../query'

export const useOffersGoogle = () => usePublicSite().data?.google_sign_in === true && platform.session.signInWithBrowser !== undefined

/** `waiting` is null while nothing is waited for; its code is null until the server has given one. */
export function useWebsiteSignIn() {
  const [waiting, setWaiting] = useState<{ code: string | null } | null>(null)
  const [problem, setProblem] = useState<string>()
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  async function go() {
    running.current?.abort()
    const own = new AbortController()
    running.current = own
    setProblem(undefined)
    setWaiting({ code: null })
    try {
      await signInWithBrowser((code) => running.current === own && setWaiting({ code }), own.signal)
    } catch (error) {
      if (own.signal.aborted) return
      setProblem(error instanceof ApiError ? error.message : platform.words.crashed)
      setWaiting(null)
    }
  }
  function cancel() {
    running.current?.abort()
    setWaiting(null)
  }
  return { waiting, problem, start: () => void go(), cancel }
}

export function GoogleSignIn({ className }: { className?: string }) {
  const offered = useOffersGoogle()
  const { waiting, problem, start, cancel } = useWebsiteSignIn()
  if (!offered) return null
  if (!waiting) {
    return (
      <div className={className}>
        <GoogleButton onClick={start} />
        {problem && (
          <div className="pt-3">
            <FormError message={problem} />
          </div>
        )}
      </div>
    )
  }
  return (
    <div className={className}>
      <div role="status" className="space-y-1 text-sm">
        <p className="font-semibold">Go on in your browser</p>
        <p className="text-muted">Sign in on the page that opened and agree there. Party goes on by itself.</p>
        {waiting.code && (
          <p className="pt-2">
            The page shows the same code: <strong className="text-lg font-semibold tracking-wider whitespace-nowrap tabular-nums">{waiting.code}</strong>
          </p>
        )}
      </div>
      <Button className="mt-4 w-full" onClick={cancel}>
        Cancel
      </Button>
    </div>
  )
}
