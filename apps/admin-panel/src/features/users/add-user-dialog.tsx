import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input, PasswordInput } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { showServerErrors } from '@/lib/forms'
import { useCurrentUser } from '@/lib/session'
import { useCreateUser } from './api'
import { ROLE_OPTIONS } from './labels'
import { nameSchema, newPasswordSchema } from './schemas'

const schema = z.object({
  full_name: nameSchema,
  email: z.email('Enter an email address, such as name@example.com.'),
  password: newPasswordSchema,
  role: z.enum(['USER', 'ADMIN', 'SUPER_ADMIN']),
})

export function AddUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add user">
      <AddUserForm onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

function AddUserForm({ onDone }: { onDone: () => void }) {
  const mayChooseRole = useCurrentUser().role === 'SUPER_ADMIN'
  const create = useCreateUser()
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { full_name: '', email: '', password: '', role: 'USER' as Schema<'RoleName'> },
  })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      const user = await create.mutateAsync(values)
      toast.success(`Added ${user.full_name}`)
      onDone()
    } catch (error) {
      showServerErrors(form, error, { email_in_use: 'email' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Name" error={errors.full_name?.message}>
        {(control) => <Input {...control} {...form.register('full_name')} autoComplete="off" />}
      </Field>
      <Field label="Email" error={errors.email?.message}>
        {(control) => <Input {...control} {...form.register('email')} type="email" autoComplete="off" />}
      </Field>
      <Field
        label="Password"
        hint="At least 12 characters. No email is sent, so pass it on yourself."
        error={errors.password?.message}
      >
        {(control) => <PasswordInput {...control} {...form.register('password')} autoComplete="new-password" />}
      </Field>
      {mayChooseRole && (
        <Field label="Role" error={errors.role?.message}>
          {(control) => (
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <Select
                  {...control}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  options={ROLE_OPTIONS}
                />
              )}
            />
          )}
        </Field>
      )}
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting}>
          Add user
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
