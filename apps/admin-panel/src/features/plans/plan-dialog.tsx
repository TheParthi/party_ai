import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { PRODUCT_NAMES } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { showServerErrors } from '@/lib/forms'
import { useCreatePlan, useUpdatePlan, type Plan, type PlanFields, type Product } from './api'

type Props = {
  product: Product
  plan: Plan | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function PlanDialog({ product, plan, open, onOpenChange }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={plan ? `Edit ${plan.name}` : 'Add a plan'}
      description={`${PRODUCT_NAMES[product]}. ${
        plan?.is_free
          ? 'Everybody without a bought plan has these limits, from their next question on.'
          : 'A change counts for new orders only.'
      }`}
    >
      <PlanForm product={product} plan={plan} onDone={() => onOpenChange(false)} />
    </Dialog>
  )
}

/** Empty means without limit. */
const amount = z
  .string()
  .trim()
  .regex(/^\d{0,7}$/, 'Enter a whole number, or leave it empty for no limit.')

const schemaFor = (isFree: boolean) =>
  z.object({
    name: z.string().trim().min(1, 'Enter a name.').max(60, 'Use at most 60 characters.'),
    description: z.string().trim().max(200, 'Use at most 200 characters.'),
    price: z
      .string()
      .trim()
      .refine(
        (value) => isFree || (/^\d{1,6}(\.\d{1,2})?$/.test(value) && Number(value) > 0),
        'Enter a price in rupees, such as 199.',
      ),
    period_days: z
      .string()
      .trim()
      .refine(
        (value) => (isFree && value === '') || (/^\d{1,4}$/.test(value) && Number(value) >= 1 && Number(value) <= 3660),
        'Enter a number of days from 1 to 3,660.',
      ),
    text_limit: amount,
    image_limit: amount,
    audio_minutes: amount,
    is_public: z.boolean(),
    is_recommended: z.boolean(),
  })
type Values = z.infer<ReturnType<typeof schemaFor>>

const LIMITS = [
  { name: 'text_limit', label: 'Text answers', suffix: 'answers' },
  { name: 'image_limit', label: 'Image answers', suffix: 'answers' },
  { name: 'audio_minutes', label: 'Listening', suffix: 'minutes' },
] as const

const toText = (value: number | null | undefined) => (value === null || value === undefined ? '' : String(value))
const toNumber = (text: string) => (text === '' ? null : Number(text))

function PlanForm({ product, plan, onDone }: { product: Product; plan: Plan | null; onDone: () => void }) {
  const isFree = plan?.is_free ?? false
  const create = useCreatePlan()
  const update = useUpdatePlan(plan?.id ?? '')
  const form = useForm<Values>({
    resolver: zodResolver(schemaFor(isFree)),
    defaultValues: {
      name: plan?.name ?? '',
      description: plan?.description ?? '',
      price: plan && !isFree ? String(Number(plan.price)) : '',
      period_days: plan ? toText(plan.period_days) : '30',
      text_limit: toText(plan?.text_limit),
      image_limit: toText(plan?.image_limit),
      audio_minutes: toText(plan?.audio_minutes),
      is_public: plan?.is_public ?? false,
      is_recommended: plan?.is_recommended ?? false,
    },
  })
  const { errors, isDirty, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    const fields: PlanFields = {
      ...values,
      price: isFree ? '0' : values.price,
      period_days: toNumber(values.period_days),
      text_limit: toNumber(values.text_limit),
      image_limit: toNumber(values.image_limit),
      audio_minutes: toNumber(values.audio_minutes),
      position: plan?.position ?? 1,
    }
    try {
      const saved = plan ? await update.mutateAsync(fields) : await create.mutateAsync({ ...fields, product })
      toast.success(`${plan ? 'Saved' : 'Added'} ${saved.name}`)
      onDone()
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field label="Name" error={errors.name?.message}>
        {(control) => <Input {...control} {...form.register('name')} autoComplete="off" />}
      </Field>
      <Field label="Short description" optional error={errors.description?.message}>
        {(control) => <Input {...control} {...form.register('description')} autoComplete="off" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {!isFree && (
          <Field label="Price" error={errors.price?.message}>
            {(control) => (
              <Input
                {...control}
                {...form.register('price')}
                prefix="₹"
                inputMode="decimal"
                placeholder="199"
                autoComplete="off"
              />
            )}
          </Field>
        )}
        <Field
          label={isFree ? 'Starts again every' : 'Lasts'}
          hint={isFree ? 'Empty gives it only once.' : undefined}
          error={errors.period_days?.message}
        >
          {(control) => (
            <Input
              {...control}
              {...form.register('period_days')}
              suffix="days"
              inputMode="numeric"
              autoComplete="off"
            />
          )}
        </Field>
      </div>
      <fieldset className="border-t pt-4">
        <legend className="float-left w-full font-medium">How much people may use in that time</legend>
        <p className="clear-both mb-3 text-sm text-muted">Empty means no limit. 0 means not included.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          {LIMITS.map(({ name, label, suffix }) => (
            <Field key={name} label={label} error={errors[name]?.message}>
              {(control) => (
                <Input
                  {...control}
                  {...form.register(name)}
                  suffix={suffix}
                  inputMode="numeric"
                  placeholder="No limit"
                  autoComplete="off"
                />
              )}
            </Field>
          ))}
        </div>
      </fieldset>
      <div className="border-t pt-3">
        <Controller
          control={form.control}
          name="is_public"
          render={({ field }) => (
            <Checkbox checked={field.value} onCheckedChange={field.onChange} onBlur={field.onBlur}>
              Show it on the website
            </Checkbox>
          )}
        />
        {!isFree && (
          <Controller
            control={form.control}
            name="is_recommended"
            render={({ field }) => (
              <Checkbox checked={field.value} onCheckedChange={field.onChange} onBlur={field.onBlur}>
                Recommend it (instead of another plan)
              </Checkbox>
            )}
          />
        )}
      </div>
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
          {plan ? 'Save plan' : 'Add plan'}
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
