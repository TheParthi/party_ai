import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { Input, PasswordInput } from '@quickassist/ui/input'
import { Notice } from '@quickassist/ui/states'
import { showProblems } from '@/lib/forms'
import { entrance } from '@/lib/return-path'
import { signIn, useSession } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { useSite } from '../site/api'
import { Entrance, useNext } from './entrance'
import { Agreement, WithGoogle } from './google'
import { emailSchema } from './schemas'

const schema = z.object({ email: emailSchema, password: z.string().min(1, 'Enter your password.') })

export function Component() {
  usePage('Sign in', 'Sign in to your Party account: your plans, what is left of them, and the downloads.')
  const session = useSession()
  const { next, given } = useNext()
  const site = useSite().data
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })
  const { errors, isSubmitting } = form.formState
  const email = useWatch({ control: form.control, name: 'email' })
  const submit = form.handleSubmit((values) => signIn(values).catch((error: unknown) => showProblems(form, error)))

  return (
    <Entrance
      title="Sign in"
      intro={
        session.status === 'signed-out' &&
        session.reason === 'expired' && (
          <Notice>You were signed out after some time. Sign in to go on where you were.</Notice>
        )
      }
      other={
        site?.signup_enabled !== false && (
          <>
            New here?{' '}
            <Link to={entrance('/signup', given)} className="link touch-link">
              Make a free account
            </Link>
          </>
        )
      }
    >
      <WithGoogle next={next} />
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label="Email" error={errors.email?.message}>
          {(control) => (
            <Input {...control} {...form.register('email')} type="email" autoComplete="username" className="h-12" />
          )}
        </Field>
        <Field
          label="Password"
          error={errors.password?.message}
          hint={
            <Link to="/forgot-password" state={{ email }} className="link touch-link">
              Forgotten your password?
            </Link>
          }
        >
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('password')}
              autoComplete="current-password"
              className="h-12"
            />
          )}
        </Field>
        <FormError message={errors.root?.message} />
        <Button type="submit" variant="primary" pending={isSubmitting} className="h-13 w-full text-base">
          Sign in
        </Button>
        {site?.google_sign_in && <Agreement />}
      </form>
    </Entrance>
  )
}
