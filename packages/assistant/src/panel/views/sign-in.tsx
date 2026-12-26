import { useState, type FormEvent } from 'react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { Field, FormError } from '@ui/field'
import { Input, PasswordInput } from '@ui/input'
import { formatWait } from '@ui/lib/format'
import { Notice } from '@ui/states'
import { ApiError } from '@/api/client'
import { signIn } from '@/api/session'
import { GoogleSignIn, useOffersGoogle } from './google-sign-in'
import { NoAccount } from './no-account'
import { ServerAddress } from './server-address'

type Problems = { email?: string; password?: string; form?: string }

function explain(error: unknown): string {
  if (!(error instanceof ApiError)) return platform.words.crashed
  if (error.status === 429 && error.retryAfter) return `Too many sign-in attempts. Try again in ${formatWait(error.retryAfter)}.`
  if (error.status === 0) return 'The server could not be reached. Check that it is running and that the address below is right.'
  return error.message
}

/** The fields and what happens when they are sent. Every sign-in page draws its own frame around it. */
export function SignInForm({ action = 'Sign in' }: { action?: string }) {
  const [problems, setProblems] = useState<Problems>({})
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const email = (values.get('email') as string).trim()
    const password = values.get('password') as string
    const found: Problems = {
      email: /^\S+@\S+$/.test(email) ? undefined : 'Enter your email address, such as name@example.com.',
      password: password ? undefined : 'Enter your password.',
    }
    setProblems(found)
    const wrong = found.email ? 'email' : found.password ? 'password' : null
    if (wrong) return form.querySelector<HTMLInputElement>(`[name=${wrong}]`)?.focus()
    setPending(true)
    try {
      await signIn({ email, password })
    } catch (error) {
      setProblems({ form: explain(error) })
      setPending(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Email" error={problems.email}>
        {(control) => <Input {...control} name="email" type="email" autoComplete="username" autoFocus />}
      </Field>
      <Field label="Password" error={problems.password}>
        {(control) => <PasswordInput {...control} name="password" autoComplete="current-password" />}
      </Field>
      <FormError message={problems.form} />
      <Button type="submit" variant="primary" pending={pending} className="w-full">
        {action}
      </Button>
    </form>
  )
}

/** Between the button of Google and the fields. */
export function OrWithPassword() {
  if (!useOffersGoogle()) return null
  return (
    <p className="flex items-center gap-3 text-sm text-muted before:flex-1 before:border-t after:flex-1 after:border-t">or with your password</p>
  )
}

export function SignIn({ expired }: { expired: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col bg-sheet min-[800px]:flex-row">
      <div className="bg-board px-5 pt-14 pb-5 text-board-ink min-[800px]:flex min-[800px]:flex-1 min-[800px]:items-end min-[800px]:p-12">
        <p className="text-poster min-[800px]:text-poster-wide">
          What are you reading?
          <br />
          What does it mean?
        </p>
      </div>
      <div className="flex flex-1 flex-col gap-6 px-5 py-6 min-[800px]:max-w-md min-[800px]:p-12">
        <div className="space-y-5">
          <h1 className="text-xl font-semibold">Sign in to Party</h1>
          {expired && (
            <Notice tone="warning">
              <span role="status">Your session ended. Sign in again to continue where you were.</span>
            </Notice>
          )}
          <GoogleSignIn />
          <OrWithPassword />
          <SignInForm />
          <NoAccount className="text-sm text-muted" />
        </div>
        <div className="mt-auto border-t pt-4">
          <ServerAddress hint={`Your administrator can tell you. ${platform.words.serverHint}`} />
        </div>
      </div>
    </main>
  )
}
