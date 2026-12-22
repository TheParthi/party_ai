import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation } from 'react-router'
import { z } from 'zod'
import { Brand } from '@/app/brand'
import { Splash } from '@/app/splash'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/components/ui/field'
import { Input, PasswordInput } from '@/components/ui/input'
import { Notice } from '@/components/ui/states'
import { formatWait } from '@/lib/format'
import { showServerErrors } from '@/lib/forms'
import { ApiError } from '@/lib/http'
import { signIn, useSession } from '@/lib/session'
import { useDocumentTitle } from '@/lib/use-document-title'

const schema = z.object({
  email: z.email('Enter your email address, such as name@example.com.'),
  password: z.string().min(1, 'Enter your password.'),
})

export function Component() {
  useDocumentTitle('Sign in')
  const session = useSession()
  const from = (useLocation().state as { from?: string } | null)?.from
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })
  const { errors, isSubmitting } = form.formState

  if (session.status === 'signed-in') return <Navigate to={from ?? '/'} replace />
  if (session.status === 'restoring') return <Splash />

  const submit = form.handleSubmit(async (values) => {
    try {
      await signIn(values)
    } catch (error) {
      if (error instanceof ApiError && error.status === 429 && error.retryAfter) {
        const wait = formatWait(error.retryAfter)
        form.setError('root', { message: `Too many sign-in attempts. Try again in ${wait}.` })
      } else {
        showServerErrors(form, error)
      }
    }
  })

  return (
    <div className="grid min-h-dvh bg-sheet lg:grid-cols-[minmax(26rem,2fr)_3fr]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Brand />
        <div className="my-auto w-full max-w-sm space-y-6 py-10">
          <h1 className="text-2xl font-semibold">Sign in to the console</h1>
          {session.status === 'signed-out' && session.reason === 'expired' && (
            <Notice tone="warning">
              <span role="status">Your session ended. Sign in again to continue where you were.</span>
            </Notice>
          )}
          <form onSubmit={submit} noValidate className="space-y-5">
            <Field label="Email" error={errors.email?.message}>
              {(control) => (
                <Input {...control} {...form.register('email')} type="email" autoComplete="username" autoFocus />
              )}
            </Field>
            <Field label="Password" error={errors.password?.message}>
              {(control) => (
                <PasswordInput {...control} {...form.register('password')} autoComplete="current-password" />
              )}
            </Field>
            <FormError message={errors.root?.message} />
            <Button type="submit" variant="primary" pending={isSubmitting} className="w-full">
              Sign in
            </Button>
          </form>
        </div>
      </main>
      <aside className="hidden items-end bg-signal p-12 text-signal-ink lg:flex">
        <p className="text-[clamp(3.5rem,6.2vw,6.5rem)] leading-[1.02] font-semibold tracking-[-0.025em] [font-stretch:88%]">
          Is it working?
          <br />
          What does it cost?
          <br />
          Who is using it?
        </p>
      </aside>
    </div>
  )
}
