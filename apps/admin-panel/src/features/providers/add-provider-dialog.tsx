import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/states'
import { showServerErrors } from '@/lib/forms'
import { useCreateProvider, useProviderTypes, type ProviderType } from './api'

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

export function AddProviderDialog({ open, onOpenChange }: DialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add provider"
      description="You add its API key in the next step."
    >
      <LoadTypes onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

function LoadTypes({ onDone }: { onDone: () => void }) {
  const { data, error, refetch, isFetching } = useProviderTypes()
  if (data) return <AddProviderForm types={data} onDone={onDone} />
  if (error) {
    return (
      <ErrorState
        title="The provider types could not be loaded"
        error={error}
        onRetry={() => void refetch()}
        retrying={isFetching}
        className="pt-0"
      />
    )
  }
  return (
    <div className="space-y-5">
      <LoadingNote>Loading the provider types</LoadingNote>
      <Skeleton className="h-10" />
      <Skeleton className="h-10" />
    </div>
  )
}

export const providerNameSchema = z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.')
export const baseUrlSchema = z
  .string()
  .trim()
  .max(300, 'Use at most 300 characters.')
  .refine((value) => value === '' || /^https?:\/\/[^\s/]+/i.test(value), 'Enter a complete address that starts with https://.')

function AddProviderForm({ types, onDone }: { types: ProviderType[]; onDone: () => void }) {
  const navigate = useNavigate()
  const create = useCreateProvider()
  const typeOf = (id: string) => types.find((type) => type.type === id)
  const needsAddress = (id: string) => typeOf(id)?.default_base_url === null
  const schema = z
    .object({ provider_type: z.string().min(1, 'Choose a type.'), name: providerNameSchema, base_url: baseUrlSchema })
    .refine((values) => !needsAddress(values.provider_type) || values.base_url !== '', {
      path: ['base_url'],
      message: 'Enter the address of the server.',
    })
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { provider_type: types[0]?.type ?? '', name: types[0]?.display_name ?? '', base_url: '' },
  })
  const { errors, isSubmitting, dirtyFields } = form.formState
  const chosen = typeOf(useWatch({ control: form.control, name: 'provider_type' }))

  const submit = form.handleSubmit(async ({ provider_type, name, base_url }) => {
    try {
      const provider = await create.mutateAsync({
        provider_type,
        name,
        base_url: needsAddress(provider_type) ? base_url : null,
      })
      toast.success(`Added ${provider.name}`)
      onDone()
      await navigate(`/providers/${provider.id}`)
    } catch (error) {
      showServerErrors(form, error, { name_in_use: 'name', private_address: 'base_url' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Type" hint={chosen?.description} error={errors.provider_type?.message}>
        {(control) => (
          <Controller
            control={form.control}
            name="provider_type"
            render={({ field }) => (
              <Select
                {...control}
                value={field.value}
                onBlur={field.onBlur}
                onValueChange={(value) => {
                  field.onChange(value)
                  form.clearErrors()
                  // Suggest a name until the person writes their own.
                  if (!dirtyFields.name) form.resetField('name', { defaultValue: typeOf(value)?.display_name ?? '' })
                }}
                options={types.map((type) => ({ value: type.type, label: type.display_name }))}
              />
            )}
          />
        )}
      </Field>
      <Field label="Name" hint="How it appears in this console." error={errors.name?.message}>
        {(control) => <Input {...control} {...form.register('name')} autoComplete="off" />}
      </Field>
      {chosen?.default_base_url === null && (
        <Field label="Address" hint={chosen.setup_hint} error={errors.base_url?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register('base_url')}
              type="url"
              inputMode="url"
              placeholder="https://llm.example.com/v1"
              autoComplete="off"
            />
          )}
        </Field>
      )}
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting}>
          Add provider
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
