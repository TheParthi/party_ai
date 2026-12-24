import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { PasswordInput } from '@quickassist/ui/input'
import { api } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { useCurrentUser } from '@/lib/session'
import { newPasswordSchema, passwordHint } from '../auth/schemas'
import { Saved } from './saved'

const schema = z.object({
  current_password: z.string().min(1, 'Enter the password you use now.'),
  new_password: newPasswordSchema,
})

export function PasswordForm() {
  const { email } = useCurrentUser()
  const [saved, setSaved] = useState(false)
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { current_password: '', new_password: '' } })
  const { errors, isDirty, isSubmitting } = form.formState
  const next = useWatch({ control: form.control, name: 'new_password' })

  const submit = form.handleSubmit(async (values) => {
    setSaved(false)
    try {
      await api.post<void>('/auth/change-password', values)
      form.reset()
      setSaved(true)
    } catch (error) {
      showProblems(form, error, { wrong_password: 'current_password' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      {/* Tells password managers which account this belongs to. */}
      <input type="text" name="username" value={email} autoComplete="username" readOnly hidden />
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
          Change password
        </Button>
        <Saved shown={saved && !isDirty}>Password changed</Saved>
      </div>
    </form>
  )
}
