import { useMemo } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { showServerErrors } from '@/lib/forms'
import { useSaveSettings, type RuntimeSettings } from './api'
import { timezoneOptions } from './timezones'

const DAYS = 'Enter a whole number of days from 1 to 366.'
const schema = z.object({
  timezone: z.string().min(1, 'Choose a timezone.'),
  // Text, so that an empty field stays empty instead of turning into 0.
  usage_period_days: z
    .string()
    .regex(/^\d{1,3}$/, DAYS)
    .refine((value) => Number(value) >= 1 && Number(value) <= 366, DAYS),
})

const toForm = (settings: RuntimeSettings) => ({
  timezone: settings.timezone,
  usage_period_days: String(settings.usage_period_days),
})

export function SystemForm({ settings }: { settings: RuntimeSettings }) {
  const save = useSaveSettings()
  const options = useMemo(() => timezoneOptions(settings.timezone), [settings.timezone])
  const form = useForm({ resolver: zodResolver(schema), defaultValues: toForm(settings) })
  const { errors, isDirty, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync({
        timezone: values.timezone,
        usage_period_days: Number(values.usage_period_days),
      })
      form.reset(toForm(saved))
      toast.success('System settings saved')
    } catch (error) {
      showServerErrors(form, error)
    }
  })

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-5">
      <Field
        label="Timezone"
        hint="Decides when a budget day or month begins. Type a city to search."
        error={errors.timezone?.message}
      >
        {(control) => (
          <Controller
            control={form.control}
            name="timezone"
            render={({ field }) => (
              <Combobox
                {...control}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                options={options}
                noMatch="No timezone matches. Try the nearest large city."
              />
            )}
          />
        )}
      </Field>
      <div className="space-y-1 text-sm">
        <p className="font-medium">Currency</p>
        <p>Indian rupee ({settings.currency})</p>
        <p className="text-muted">
          Fixed, because limits and past costs are stored in rupees and changing it would make them wrong.
        </p>
      </div>
      <Field
        label="Usage period"
        hint="How far back the Usage & Billing page looks when it opens."
        error={errors.usage_period_days?.message}
      >
        {(control) => (
          <Input
            {...control}
            {...form.register('usage_period_days')}
            inputMode="numeric"
            placeholder="30"
            suffix="days"
            className="max-w-36"
          />
        )}
      </Field>
      <FormError message={errors.root?.message} />
      <Button type="submit" variant="primary" pending={isSubmitting} disabled={!isDirty}>
        Save system settings
      </Button>
    </form>
  )
}
