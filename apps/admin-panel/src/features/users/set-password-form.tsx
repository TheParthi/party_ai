import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { PasswordInput } from '@/components/ui/input'
import { showServerErrors } from '@/lib/forms'
import { useSetPassword, type UserDetail } from './api'
import { newPasswordSchema } from './schemas'

const schema = z.object({ password: newPasswordSchema })

/** For somebody who forgot theirs. No email can be sent, so the administrator passes the new one on. */
export function SetPasswordForm({ user, onDone }: { user: UserDetail; onDone: () => void }) {
  const change = useSetPassword(user.id)
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { password: '' } })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async ({ password }) => {
    try {
      await change.mutateAsync(password)
      toast.success(`Set a new password for ${user.full_name}`)
      onDone()
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field
        label="New password"
        hint="At least 12 characters. Pass it on yourself, and ask them to change it after signing in."
        error={errors.password?.message}
      >
        {(control) => <PasswordInput {...control} {...form.register('password')} autoComplete="new-password" />}
      </Field>
      <p className="text-sm text-muted">They are signed out everywhere, and the old password stops working.</p>
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting}>
          Set new password
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
