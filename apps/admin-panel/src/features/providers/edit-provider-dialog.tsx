import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { showServerErrors } from '@/lib/forms'
import { baseUrlSchema, providerNameSchema } from './add-provider-dialog'
import { useUpdateProvider, type Provider } from './api'

type Props = { provider: Provider; open: boolean; onOpenChange: (open: boolean) => void }

export function EditProviderDialog({ provider, open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`Edit ${provider.name}`}>
      <EditProviderForm provider={provider} onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

function EditProviderForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const update = useUpdateProvider(provider.id)
  const hasAddress = provider.base_url !== null
  const schema = z
    .object({ name: providerNameSchema, base_url: baseUrlSchema })
    .refine((values) => !hasAddress || values.base_url !== '', { path: ['base_url'], message: 'Enter the address.' })
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: provider.name, base_url: provider.base_url ?? '' },
  })
  const { errors, isDirty, isSubmitting, dirtyFields } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await update.mutateAsync({
        name: values.name,
        ...(dirtyFields.base_url && { base_url: values.base_url }),
      })
      toast.success(`Saved ${saved.name}`)
      onDone()
    } catch (error) {
      showServerErrors(form, error, { name_in_use: 'name', private_address: 'base_url', credential_in_use: 'base_url' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Name" error={errors.name?.message}>
        {(control) => <Input {...control} {...form.register('name')} autoComplete="off" />}
      </Field>
      {hasAddress && (
        <Field
          label="Address"
          hint={
            provider.credential
              ? 'To change the address, revoke the API key first. That way a stored key is never sent to a new server.'
              : undefined
          }
          error={errors.base_url?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...form.register('base_url')}
              type="url"
              inputMode="url"
              autoComplete="off"
              readOnly={provider.credential !== null}
            />
          )}
        </Field>
      )}
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
          Save
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
