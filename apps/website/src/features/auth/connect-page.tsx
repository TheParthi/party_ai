/** A program opened this page to sign in: whoever is signed in here agrees, and the program goes on by itself. */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate, useNavigate, useParams } from 'react-router'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@quickassist/ui/button'
import { FormError } from '@quickassist/ui/field'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { Splash } from '@/app/splash'
import { Problem } from '@/components/problem'
import { api, ApiError } from '@/lib/api'
import { reasonOf } from '@/lib/reason'
import { entrance } from '@/lib/return-path'
import { restoreSession, useSession, type CurrentUser } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { PRODUCTS, useSite } from '../site/api'
import { Columns } from './entrance'
import { Agreement, googleAddress } from './google'
import { Beside } from './reminder'

type Asked = Schema<'BrowserSignInAsked'>
export const programOf = (client: Asked['client']) => PRODUCTS[client === 'desktop' ? 'DESKTOP' : 'EXTENSION'].inText

export function Component() {
  usePage('Sign in to a program', 'Sign in to the Party extension or the Windows app.', { unlisted: true })
  const { id } = useParams()
  const session = useSession()
  const site = useSite()
  const here = `/connect/${id}`

  if (session.status === 'restoring' || site.isPending) return <Splash />
  if (session.status === 'unreachable') {
    return (
      <div className="page py-20">
        <Problem
          title="This page cannot be used at the moment"
          error={session.error}
          onRetry={() => void restoreSession()}
        />
      </div>
    )
  }
  // The button in the program said Google, so nobody has to press it a second time here.
  if (session.status === 'signed-out')
    return site.data?.google_sign_in ? <ToGoogle next={here} /> : <Navigate to={entrance('/signin', here)} replace />
  return <Agree id={id!} user={session.user} />
}

function ToGoogle({ next }: { next: string }) {
  const address = googleAddress(next)
  useEffect(() => window.location.replace(address), [address])
  return (
    <Columns title="Going to Google" aside={null}>
      <p className="text-lg">
        If nothing happens,{' '}
        <a href={address} className="link">
          go on to Google
        </a>
        .
      </p>
    </Columns>
  )
}

function Agree({ id, user }: { id: string; user: CurrentUser }) {
  const navigate = useNavigate()
  const google = useSite().data?.google_sign_in
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['connect', id],
    queryFn: ({ signal }) => api.get<Asked>(`/auth/browser/${encodeURIComponent(id)}`, { signal }),
    staleTime: Infinity,
  })
  const [pending, setPending] = useState<'yes' | 'no' | null>(null)
  const [problem, setProblem] = useState<string>()

  async function answer(what: 'yes' | 'no') {
    setPending(what)
    setProblem(undefined)
    const address = `/auth/browser/${encodeURIComponent(id)}`
    try {
      await (what === 'yes' ? api.post<void>(`${address}/agree`) : api.delete(address))
    } catch (failure) {
      setProblem(reasonOf(failure))
      setPending(null)
      return
    }
    // The extension sees this address and signs in at once.
    await navigate('/connect/done', { replace: true, state: { client: what === 'yes' ? data?.client : null } })
  }

  if (error) {
    const isOver = error instanceof ApiError && [404, 422].includes(error.status)
    return (
      <Columns title="Sign in to Party" aside={null}>
        {isOver ? (
          <p className="text-lg">
            This sign-in is over. Press <strong className="font-semibold">Continue with Google</strong> in the program
            once more, and use the page that opens then.
          </p>
        ) : (
          <Problem
            title="This page could not be loaded"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
          />
        )}
      </Columns>
    )
  }
  if (!data) {
    return (
      <Columns title="Sign in to Party" aside={null}>
        <LoadingNote>Loading</LoadingNote>
        <Skeleton className="h-6" />
        <Skeleton className="h-13" />
      </Columns>
    )
  }
  const program = programOf(data.client)
  return (
    <Columns
      title={`Sign in to the ${program}?`}
      aside={
        <Beside title="The same code in both places">
          <p className="type-statement tracking-wider whitespace-nowrap tabular-nums">{data.code}</p>
          <p className="text-lg">
            The {program} shows a code while it waits. If you see another one there, or did not open this page yourself,
            say no.
          </p>
        </Beside>
      }
    >
      <p className="text-lg">
        It will use the account <strong className="font-semibold wrap-anywhere">{user.email}</strong>: the same plans,
        limits and conversations as here.
      </p>
      <FormError message={problem} />
      <div className="flex flex-wrap gap-3">
        <Button
          variant="primary"
          className="h-13 px-7 text-base"
          pending={pending === 'yes'}
          disabled={pending !== null}
          onClick={() => void answer('yes')}
        >
          Yes, sign in
        </Button>
        <Button
          className="h-13 px-7 text-base"
          pending={pending === 'no'}
          disabled={pending !== null}
          onClick={() => void answer('no')}
        >
          No
        </Button>
      </div>
      {google && (
        <p>
          Not your account?{' '}
          <a href={googleAddress(`/connect/${id}`)} className="link touch-link">
            Choose another Google account
          </a>
        </p>
      )}
      <Agreement />
    </Columns>
  )
}
