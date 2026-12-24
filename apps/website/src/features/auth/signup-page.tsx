import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { Input, PasswordInput } from '@quickassist/ui/input'
import { MailTo, ToNewTab } from '@/components/links'
import { ApiError } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { entrance } from '@/lib/return-path'
import { register } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { useQueryClient } from '@tanstack/react-query'
import { useSite } from '../site/api'
import { Entrance, useNext } from './entrance'
import { emailSchema, nameSchema, newPasswordSchema, passwordHint } from './schemas'

const schema = z.object({ full_name: nameSchema, email: emailSchema, password: newPasswordSchema })

export function Component() {
  usePage('Sign up', 'Make a free Party account. It gives you both downloads and the free plan of each product.')
  const { given } = useNext()
  const site = useSite().data
  const signInLink = (
    <Link to={entrance('/signin', given)} className="link touch-link">
      Sign in
    </Link>
  )
  if (site?.signup_enabled === false) return <Closed email={site.support_email}>{signInLink}</Closed>
  return (
    <Entrance title="Sign up" other={<>You have an account? {signInLink}</>}>
      <SignupForm />
    </Entrance>
  )
}

function SignupForm() {
  const client = useQueryClient()
  // Checked when it is sent. A message that appears when a field is left would push the button away under the pointer.
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { full_name: '', email: '', password: '' },
  })
  const { errors, isSubmitting } = form.formState
  const password = useWatch({ control: form.control, name: 'password' })

  const submit = form.handleSubmit(async (values) => {
    try {
      await register(values)
    } catch (error) {
      showProblems(form, error, { email_in_use: 'email' })
      // An administrator has closed it since this page was opened.
      if (error instanceof ApiError && error.code === 'signup_closed')
        void client.invalidateQueries({ queryKey: ['site'] })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Name" error={errors.full_name?.message}>
        {(control) => <Input {...control} {...form.register('full_name')} autoComplete="name" className="h-12" />}
      </Field>
      <Field label="Email" error={errors.email?.message} hint="You sign in with it, here and in both programs.">
        {(control) => (
          <Input {...control} {...form.register('email')} type="email" autoComplete="username" className="h-12" />
        )}
      </Field>
      <Field label="Password" error={errors.password?.message} hint={!errors.password && passwordHint(password)}>
        {(control) => (
          <PasswordInput {...control} {...form.register('password')} autoComplete="new-password" className="h-12" />
        )}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} className="h-13 w-full text-base">
        Make my account
      </Button>
      <p className="text-muted">
        With an account you agree to the <ToNewTab to="/terms">terms</ToNewTab> and say that you are 18 or older. See{' '}
        <ToNewTab to="/privacy">what happens to your data</ToNewTab>.
      </p>
    </form>
  )
}

function Closed({ email, children }: { email: string; children: React.ReactNode }) {
  return (
    <Entrance title="Sign up" other={<>You have an account? {children}</>}>
      <div className="space-y-3 text-lg">
        <p>
          <strong className="font-semibold">New accounts cannot be made at the moment.</strong> Everybody who has one
          can go on using Party.
        </p>
        {email && (
          <p>
            To hear when it opens again, write to <MailTo email={email} />.
          </p>
        )}
      </div>
    </Entrance>
  )
}
