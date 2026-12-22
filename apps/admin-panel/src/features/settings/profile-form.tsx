import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { nameSchema } from '@/features/users/schemas'
import { api } from '@/lib/api'
import { showServerErrors } from '@/lib/forms'
import { updateCurrentUser, useCurrentUser, type CurrentUser } from '@/lib/session'

const schema = z.object({ full_name: nameSchema })

export function ProfileForm() {
  const user = useCurrentUser()
  const save = useMutation({ mutationFn: (changes: { full_name: string }) => api.patch<CurrentUser>('/auth/me', changes) })
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { full_name: user.full_name } })
  const { errors, isDirty, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync(values)
      updateCurrentUser(saved)
      form.reset({ full_name: saved.full_name })
      toast.success('Name saved')
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      <Field label="Name" hint={`You sign in as ${user.email}.`} error={errors.full_name?.message}>
        {(control) => <Input {...control} {...form.register('full_name')} autoComplete="name" />}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
        Save name
      </Button>
    </form>
  )
}
