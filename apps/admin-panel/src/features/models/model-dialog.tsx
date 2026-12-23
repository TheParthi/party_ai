import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Combobox } from '@/components/ui/combobox'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Notice } from '@/components/ui/states'
import { useProviders } from '@/features/providers/api'
import { FAILURES } from '@/features/providers/labels'
import { showServerErrors } from '@/lib/forms'
import { useAvailableModels, useCreateModel, useUpdateModel, type Model } from './api'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; model?: Model; providerId: string }

export function ModelDialog({ open, onOpenChange, model, providerId }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={model ? `Edit ${model.display_name}` : 'Add model'}>
      <ModelForm model={model} providerId={providerId} onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

const priceSchema = z
  .string()
  .trim()
  .regex(/^(\d{1,8}(\.\d{1,6})?)?$/, 'Enter an amount such as 25 or 0.075.')
const tokensSchema = z
  .string()
  .trim()
  .regex(/^([1-9]\d{0,7})?$/, 'Enter a whole number of tokens.')

const schema = z
  .object({
    provider_id: z.string().min(1, 'Choose a provider.'),
    model_identifier: z
      .string()
      .trim()
      .min(1, 'Choose or enter a model.')
      .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/, 'Use the exact name from the provider, without spaces.'),
    display_name: z.string().trim().min(1, 'Enter a name.').max(120, 'Use at most 120 characters.'),
    input_price_per_million: priceSchema,
    output_price_per_million: priceSchema,
    price_currency: z.enum(['INR', 'USD']),
    price_source: z.string().trim().max(300, 'Use at most 300 characters.'),
    price_verified: z.boolean(),
    context_window: tokensSchema,
    max_output_tokens: tokensSchema,
    supports_text_input: z.boolean(),
    supports_text_output: z.boolean(),
    supports_image_input: z.boolean(),
    supports_streaming: z.boolean(),
  })
  .superRefine((values, context) => {
    const [input, output] = [values.input_price_per_million, values.output_price_per_million]
    if (input && !output) context.addIssue({ code: 'custom', path: ['output_price_per_million'], message: 'Enter this price too.' })
    if (output && !input) context.addIssue({ code: 'custom', path: ['input_price_per_million'], message: 'Enter this price too.' })
    if (values.price_verified && !values.price_source) {
      context.addIssue({ code: 'custom', path: ['price_source'], message: 'Say where the prices come from.' })
    }
  })

type Values = z.infer<typeof schema>

/** 0.100000 from the backend becomes 0.1. */
const plain = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(Number(value)))

const toForm = (model: Model | undefined, providerId: string): Values => ({
  provider_id: model?.provider_id ?? providerId,
  model_identifier: model?.model_identifier ?? '',
  display_name: model?.display_name ?? '',
  input_price_per_million: plain(model?.input_price_per_million),
  output_price_per_million: plain(model?.output_price_per_million),
  price_currency: model?.price_currency ?? 'USD',
  price_source: model?.price_source ?? '',
  price_verified: model?.price_verified ?? false,
  context_window: plain(model?.context_window),
  max_output_tokens: plain(model?.max_output_tokens),
  supports_text_input: model?.supports_text_input ?? true,
  supports_text_output: model?.supports_text_output ?? true,
  supports_image_input: model?.supports_image_input ?? false,
  supports_streaming: model?.supports_streaming ?? true,
})

function toInput(values: Values) {
  const priced = values.input_price_per_million !== ''
  return {
    display_name: values.display_name,
    input_price_per_million: priced ? values.input_price_per_million : null,
    output_price_per_million: priced ? values.output_price_per_million : null,
    price_currency: priced ? values.price_currency : null,
    price_source: values.price_source || null,
    price_verified: priced && values.price_verified,
    context_window: values.context_window ? Number(values.context_window) : null,
    max_output_tokens: values.max_output_tokens ? Number(values.max_output_tokens) : null,
    supports_text_input: values.supports_text_input,
    supports_text_output: values.supports_text_output,
    supports_image_input: values.supports_image_input,
    supports_streaming: values.supports_streaming,
  }
}

function ModelForm({ model, providerId, onDone }: { model?: Model; providerId: string; onDone: () => void }) {
  const create = useCreateModel()
  const update = useUpdateModel()
  const form = useForm({ resolver: zodResolver(schema), defaultValues: toForm(model, providerId) })
  const { errors, isDirty, isSubmitting } = form.formState
  const prices = useWatch({ control: form.control, name: ['input_price_per_million', 'output_price_per_million'] })
  const verified = useWatch({ control: form.control, name: 'price_verified' })
  const priced = prices.some((price) => price !== '')

  const submit = form.handleSubmit(async (values) => {
    try {
      if (model) {
        await update.mutateAsync({ id: model.id, ...toInput(values) })
        toast.success(`Saved ${values.display_name}`)
      } else {
        const { provider_id, model_identifier } = values
        const added = await create.mutateAsync({ provider_id, model_identifier, ...toInput(values) })
        if (added.last_validation_error) {
          toast.warning(`Added ${added.display_name}, but it could not be confirmed`, {
            description: FAILURES[added.last_validation_error].advice,
          })
        } else if (added.availability === 'AVAILABLE') {
          toast.success(`Added ${added.display_name}`, { description: 'Turn it on when you want to use it.' })
        } else {
          toast.success(`Added ${added.display_name}`, { description: 'Add an API key to its provider to check it.' })
        }
      }
      onDone()
    } catch (error) {
      showServerErrors(form, error, { model_exists: 'model_identifier' })
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {!model && <ChooseModel form={form} />}
      <Field label="Name" hint="How it appears in this console." error={errors.display_name?.message}>
        {(control) => <Input {...control} {...form.register('display_name')} autoComplete="off" />}
      </Field>

      <fieldset className="space-y-4 border-t pt-4">
        <legend className="float-left mb-1 w-full font-medium">Price for a million tokens</legend>
        <p className="clear-both text-sm text-muted">
          Copy it from the provider’s price page. Leave it empty if you do not know it: the model still works, and a
          fixed allowance counts against the budget.
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Input" error={errors.input_price_per_million?.message}>
            {(control) => <Input {...control} {...form.register('input_price_per_million')} inputMode="decimal" autoComplete="off" />}
          </Field>
          <Field label="Output" error={errors.output_price_per_million?.message}>
            {(control) => <Input {...control} {...form.register('output_price_per_million')} inputMode="decimal" autoComplete="off" />}
          </Field>
          <Field label="Currency">
            {(control) => (
              <Controller
                control={form.control}
                name="price_currency"
                render={({ field }) => (
                  <Select
                    {...control}
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    options={[
                      { value: 'USD', label: 'US dollar' },
                      { value: 'INR', label: 'Rupee' },
                    ]}
                  />
                )}
              />
            )}
          </Field>
        </div>
        {priced && (
          <>
            <Field label="Source" optional={!verified} hint="A link or a note, such as the price page and the date." error={errors.price_source?.message}>
              {(control) => <Input {...control} {...form.register('price_source')} autoComplete="off" />}
            </Field>
            <Tick form={form} name="price_verified">
              I checked these prices at the source
            </Tick>
          </>
        )}
      </fieldset>

      <fieldset className="space-y-4 border-t pt-4">
        <legend className="float-left mb-1 w-full font-medium">Limits and abilities</legend>
        <div className="clear-both grid gap-4 sm:grid-cols-2">
          <Field label="Reads at most" optional error={errors.context_window?.message}>
            {(control) => <Input {...control} {...form.register('context_window')} inputMode="numeric" suffix="tokens" autoComplete="off" />}
          </Field>
          <Field label="Writes at most" optional error={errors.max_output_tokens?.message}>
            {(control) => <Input {...control} {...form.register('max_output_tokens')} inputMode="numeric" suffix="tokens" autoComplete="off" />}
          </Field>
        </div>
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Tick form={form} name="supports_text_input">Reads text</Tick>
          <Tick form={form} name="supports_text_output">Writes text</Tick>
          <Tick form={form} name="supports_streaming">Streams answers</Tick>
          <Tick form={form} name="supports_image_input">Reads images</Tick>
        </div>
      </fieldset>

      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting} disabled={model && !isDirty}>
          {model ? 'Save' : 'Add model'}
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}

type Flag = 'price_verified' | 'supports_text_input' | 'supports_text_output' | 'supports_image_input' | 'supports_streaming'

function Tick({ form, name, children }: { form: UseFormReturn<Values>; name: Flag; children: string }) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <Checkbox checked={field.value} onCheckedChange={field.onChange} onBlur={field.onBlur}>
          {children}
        </Checkbox>
      )}
    />
  )
}

/** Provider and model. The list comes from the provider; when it cannot be read, the name can be typed. */
function ChooseModel({ form }: { form: UseFormReturn<Values> }) {
  const providers = useProviders()
  const { errors, dirtyFields } = form.formState
  const providerId = useWatch({ control: form.control, name: 'provider_id' })
  const provider = providers.data?.find((entry) => entry.id === providerId)
  const available = useAvailableModels(provider?.credential ? provider.id : '')

  function choose(identifier: string) {
    form.setValue('model_identifier', identifier, { shouldDirty: true, shouldValidate: true })
    const chosen = available.data?.find((entry) => entry.identifier === identifier)
    if (!chosen) return
    if (!dirtyFields.display_name) form.resetField('display_name', { defaultValue: chosen.display_name })
    form.setValue('context_window', plain(chosen.context_window))
    form.setValue('max_output_tokens', plain(chosen.max_output_tokens))
  }

  return (
    <>
      <Field label="Provider" error={errors.provider_id?.message ?? (providers.error ? 'The providers could not be loaded.' : undefined)}>
        {(control) => (
          <Controller
            control={form.control}
            name="provider_id"
            render={({ field }) => (
              <Select
                {...control}
                value={field.value}
                onBlur={field.onBlur}
                onValueChange={(value) => {
                  field.onChange(value)
                  form.setValue('model_identifier', '')
                }}
                placeholder="Choose a provider"
                options={(providers.data ?? []).map(({ id, name }) => ({ value: id, label: name }))}
              />
            )}
          />
        )}
      </Field>
      {provider && !provider.credential && (
        <Notice tone="warning">This provider has no API key, so the model cannot be checked or turned on yet.</Notice>
      )}
      {available.error && (
        <Notice tone="warning">The provider’s list could not be read: {available.error.message} You can type the name.</Notice>
      )}
      {provider && (
        <Field
          label="Model"
          hint={available.isLoading ? 'Asking the provider which models it offers.' : undefined}
          error={errors.model_identifier?.message}
        >
          {(control) =>
            available.data?.length ? (
              <Controller
                control={form.control}
                name="model_identifier"
                render={({ field }) => (
                  <Combobox
                    {...control}
                    value={field.value}
                    onValueChange={choose}
                    onBlur={field.onBlur}
                    placeholder="Search the provider’s models"
                    noMatch="The provider does not list such a model."
                    options={available.data
                      .filter((entry) => !entry.already_added)
                      .map((entry) => ({
                        value: entry.identifier,
                        label: entry.identifier,
                        description: entry.display_name === entry.identifier ? undefined : entry.display_name,
                      }))}
                  />
                )}
              />
            ) : (
              <Input
                {...control}
                {...form.register('model_identifier')}
                autoComplete="off"
                spellCheck={false}
                disabled={available.isLoading}
              />
            )
          }
        </Field>
      )}
    </>
  )
}
