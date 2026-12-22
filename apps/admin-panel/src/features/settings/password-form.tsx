import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/components/ui/field'
import { PasswordInput } from '@/components/ui/input'
import { newPasswordSchema } from '@/features/users/schemas'
import { api } from '@/lib/api'
import { showServerErrors } from '@/lib/forms'
import { useCurrentUser } from '@/lib/session'

const schema = z.object({
  current_password: z.string().min(1, 'Enter the password you use now.'),
  new_password: newPasswordSchema,
})

export function PasswordForm() {
  const { email } = useCurrentUser()
  const change = useMutation({
    mutationFn: (input: Schema<'PasswordChange'>) => api.post<void>('/auth/change-password', input),
  })
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { current_password: '', new_password: '' } })
  const { errors, isDirty, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      await change.mutateAsync(values)
      form.reset()
      toast.success('Password changed')
    } catch (error) {
      showServerErrors(form, error, { wrong_password: 'current_password' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      {/* Tells password managers which account this belongs to. */}
      <input type="text" name="username" value={email} autoComplete="username" readOnly hidden />
      <Field label="Current password" error={errors.current_password?.message}>
        {(control) => (
          <PasswordInput {...control} {...form.register('current_password')} autoComplete="current-password" />
        )}
      </Field>
      <Field label="New password" hint="At least 12 characters." error={errors.new_password?.message}>
        {(control) => <PasswordInput {...control} {...form.register('new_password')} autoComplete="new-password" />}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
        Change password
      </Button>
    </form>
  )
}
