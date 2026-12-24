import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { PRODUCT_NAMES, type Product } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioCards } from '@/components/ui/radio-cards'
import { useGiveExtra } from '@/features/plans/api'
import { showServerErrors } from '@/lib/forms'

type Props = {
  person: { id: string; name: string }
  product: Product
  onOpenChange: (open: boolean) => void
}

const count = z
  .string()
  .trim()
  .regex(/^\d{0,7}$/, 'Enter a whole number.')

const schema = z
  .object({
    mode: z.enum(['MORE', 'UNLIMITED']),
    text_extra: count,
    image_extra: count,
    audio_minutes_extra: count,
    days: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || (/^\d{1,4}$/.test(value) && Number(value) >= 1 && Number(value) <= 3660),
        'Enter 1 to 3,660 days.',
      ),
    note: z.string().trim().max(200, 'Use at most 200 characters.'),
  })
  .refine((values) => values.mode === 'UNLIMITED' || AMOUNTS.some(({ name }) => Number(values[name]) > 0), {
    path: ['text_extra'],
    message: 'Enter at least one amount.',
  })

const AMOUNTS = [
  { name: 'text_extra', label: 'Text answers', suffix: 'answers' },
  { name: 'image_extra', label: 'Image answers', suffix: 'answers' },
  { name: 'audio_minutes_extra', label: 'Listening', suffix: 'minutes' },
] as const

const MODES = [
  {
    value: 'MORE',
    label: 'More of it',
    description: 'Added to the limits of their plan.',
  },
  {
    value: 'UNLIMITED',
    label: 'No limits',
    description: 'Completely free for this person.',
  },
] as const

/** Extend what one person may use, or lift their limits. */
export function GiveExtraDialog({ person, product, onOpenChange }: Props) {
  const give = useGiveExtra(person.id)
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      mode: 'MORE' as const,
      text_extra: '',
      image_extra: '',
      audio_minutes_extra: '',
      days: '',
      note: '',
    } as z.infer<typeof schema>,
  })
  const { errors, isSubmitting } = form.formState
  const mode = useWatch({ control: form.control, name: 'mode' })

  const submit = form.handleSubmit(async (values) => {
    const more = (text: string) => (values.mode === 'MORE' ? Number(text) : 0)
    try {
      await give.mutateAsync({
        product,
        is_unlimited: values.mode === 'UNLIMITED',
        text_extra: more(values.text_extra),
        image_extra: more(values.image_extra),
        audio_minutes_extra: more(values.audio_minutes_extra),
        days: values.days === '' ? null : Number(values.days),
        note: values.note,
      })
      toast.success(
        values.mode === 'UNLIMITED' ? `${person.name} has no limits now` : `${person.name} can use more now`,
      )
      onOpenChange(false)
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={`Give ${person.name} more`}
      description={`${PRODUCT_NAMES[product]}. It counts from their next question on.`}
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <Controller
          control={form.control}
          name="mode"
          render={({ field }) => (
            <RadioCards label="What to give" value={field.value} onValueChange={field.onChange} options={MODES} />
          )}
        />
        {mode === 'MORE' && (
          <div className="grid gap-4 sm:grid-cols-3">
            {AMOUNTS.map(({ name, label, suffix }) => (
              <Field key={name} label={label} error={errors[name]?.message}>
                {(control) => (
                  <Input
                    {...control}
                    {...form.register(name)}
                    suffix={suffix}
                    inputMode="numeric"
                    placeholder="None"
                    autoComplete="off"
                  />
                )}
              </Field>
            ))}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="For how long" hint="Empty keeps it until you take it back." error={errors.days?.message}>
            {(control) => (
              <Input
                {...control}
                {...form.register('days')}
                suffix="days"
                inputMode="numeric"
                placeholder="Always"
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Note" optional hint="Only administrators see it." error={errors.note?.message}>
            {(control) => <Input {...control} {...form.register('note')} autoComplete="off" />}
          </Field>
        </div>
        <FormError message={errors.root?.message} />
        <DialogFooter>
          <Button type="submit" variant="primary" pending={isSubmitting}>
            {mode === 'UNLIMITED' ? 'Lift the limits' : 'Give more'}
          </Button>
          <Button onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
