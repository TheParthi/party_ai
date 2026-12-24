import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button } from '@quickassist/ui/button'
import { Field, FormError } from '@quickassist/ui/field'
import { Input } from '@quickassist/ui/input'
import { api } from '@/lib/api'
import { showProblems } from '@/lib/forms'
import { updateCurrentUser, useCurrentUser, type CurrentUser } from '@/lib/session'
import { nameSchema } from '../auth/schemas'
import { Saved } from './saved'

const schema = z.object({ full_name: nameSchema })

export function NameForm() {
  const user = useCurrentUser()
  const [saved, setSaved] = useState(false)
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { full_name: user.full_name } })
  const { errors, isDirty, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    setSaved(false)
    try {
      const changed = await api.patch<CurrentUser>('/auth/me', values)
      updateCurrentUser(changed)
      form.reset({ full_name: changed.full_name })
      setSaved(true)
    } catch (error) {
      showProblems(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      <Field label="Name" hint={`You sign in as ${user.email}.`} error={errors.full_name?.message}>
        {(control) => <Input {...control} {...form.register('full_name')} autoComplete="name" className="h-12" />}
      </Field>
      <FormError message={errors.root?.message} />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" className="h-12 px-6" pending={isSubmitting} disabled={!isDirty}>
          Save name
        </Button>
        <Saved shown={saved && !isDirty}>Name saved</Saved>
      </div>
    </form>
  )
}
