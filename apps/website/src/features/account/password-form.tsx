import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { PasswordInput } from '@quickassist/ui/input'
import { api } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { updateCurrentUser, useCurrentUser } from '@/lib/session'
import { newPasswordSchema, passwordHint } from '../auth/schemas'
import { Saved } from './saved'
import { isTooLate, SignInAgain } from './sign-in-again'

const schema = (hasPassword: boolean) =>
  z.object({
    current_password: hasPassword ? z.string().min(1, 'Enter the password you use now.') : z.string(),
    new_password: newPasswordSchema,
  })

export function PasswordForm() {
  const user = useCurrentUser()
  const { email, has_password: hasPassword } = user
  const [saved, setSaved] = useState<string | null>(null)
  const [late, setLate] = useState(false)
  const form = useForm({
    resolver: zodResolver(schema(hasPassword)),
    defaultValues: { current_password: '', new_password: '' },
  })
  const { errors, isDirty, isSubmitting } = form.formState
  const next = useWatch({ control: form.control, name: 'new_password' })

  const submit = form.handleSubmit(async (values) => {
    setSaved(null)
    try {
      const { current_password, new_password } = values
      await api.post<void>('/auth/change-password', hasPassword ? { current_password, new_password } : { new_password })
      form.reset()
      setSaved(hasPassword ? 'Password changed' : 'Password set')
      updateCurrentUser({ ...user, has_password: true })
    } catch (error) {
      if (isTooLate(error)) return setLate(true)
      showProblems(form, error, { wrong_password: 'current_password' })
    }
  })

  if (late) return <SignInAgain what="choose a password" />
  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      {/* Tells password managers which account this belongs to. */}
      <input type="text" name="username" value={email} autoComplete="username" readOnly hidden />
      {hasPassword ? (
        <Field label="Current password" error={errors.current_password?.message}>
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('current_password')}
              what="current password"
              autoComplete="current-password"
              className="h-12"
            />
          )}
        </Field>
      ) : (
        <p>You sign in with Google and need no password. With one you can also sign in without Google.</p>
      )}
      <Field
        label="New password"
        hint={!errors.new_password && passwordHint(next)}
        error={errors.new_password?.message}
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('new_password')}
            what="new password"
            autoComplete="new-password"
            className="h-12"
          />
        )}
      </Field>
      <FormError message={errors.root?.message} />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" className="h-12 px-6" pending={isSubmitting} disabled={!isDirty}>
          {hasPassword ? 'Change password' : 'Set password'}
        </Button>
        <Saved shown={saved !== null && !isDirty}>{saved ?? ''}</Saved>
      </div>
    </form>
  )
}
