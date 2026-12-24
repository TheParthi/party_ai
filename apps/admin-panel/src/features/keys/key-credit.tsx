import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { describeMoment } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Meter } from '@/components/ui/meter'
import { Section } from '@/components/ui/page'
import { Select } from '@/components/ui/select'
import { EmptyState, Notice } from '@/components/ui/states'
import { showServerErrors } from '@/lib/forms'
import { formatDate, formatMoney } from '@/lib/format'
import { useSetCredit, type KeyTracking } from './api'

/** The money at the provider. Providers do not tell it, so the administrator enters it and spending is taken off. */
export function KeyCredit({ tracked: key }: { tracked: KeyTracking }) {
  const [open, setOpen] = useState<'set' | 'stop' | null>(null)
  const save = useSetCredit(key.provider_id)
  const { credit } = key
  return (
    <Section
      title="Credit at the provider"
      description="No provider tells its credit to other programs. Enter what its website shows, and Party takes off what the answers cost."
      actions={
        credit && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setOpen('set')}>Correct credit</Button>
            <Button variant="ghost" onClick={() => setOpen('stop')}>
              Stop tracking
            </Button>
          </div>
        )
      }
    >
      {credit ? (
        <CreditView credit={credit} name={key.provider_name} />
      ) : (
        <EmptyState
          title="The credit is not tracked"
          className="pt-0"
          action={<Button onClick={() => setOpen('set')}>Enter credit</Button>}
        >
          For a free key there is nothing to enter: only the limits above count.
        </EmptyState>
      )}
      <Dialog
        open={open === 'set'}
        onOpenChange={(stay) => !stay && setOpen(null)}
        title={`Credit at ${key.provider_name}`}
        description="Enter what is there now. Spending is counted from this moment on."
      >
        <CreditForm tracked={key} onDone={() => setOpen(null)} />
      </Dialog>
      <ConfirmDialog
        open={open === 'stop'}
        onOpenChange={(stay) => !stay && setOpen(null)}
        tone="default"
        title="Stop tracking the credit?"
        description="Only the number you entered is removed. The use of the key is still recorded."
        confirmLabel="Stop tracking"
        onConfirm={async () => {
          await save.mutateAsync({ amount: null, currency: null })
          toast.success('The credit is not tracked any more')
        }}
      />
    </Section>
  )
}

function CreditView({ credit, name }: { credit: NonNullable<KeyTracking['credit']>; name: string }) {
  const money = (value: string | number) => formatMoney(value, credit.currency)
  if (credit.left === null || credit.spent === null) {
    return (
      <Notice tone="warning">
        {money(credit.amount)} on {formatDate(credit.since)}. What is left cannot be worked out until the rate from
        dollars to rupees is set under{' '}
        <Link to="/system" className="underline underline-offset-2">
          System Configuration
        </Link>
        .
      </Notice>
    )
  }
  const [amount, left] = [Number(credit.amount), Math.max(Number(credit.left), 0)]
  const share = amount > 0 ? left / amount : 0
  return (
    <div className="max-w-2xl space-y-2.5 text-sm">
      <p className="tabular-nums">
        <span className="font-semibold">{money(left)}</span> of {money(amount)} left
      </p>
      <Meter
        label={`Credit at ${name}`}
        valueText={`${money(credit.spent)} of ${money(amount)} used`}
        value={amount - left}
        max={amount}
        tone={left === 0 ? 'danger' : share <= 0.2 ? 'warning' : 'normal'}
      />
      <p className="text-muted">
        {left === 0
          ? 'By this estimate nothing is left. Add money at the provider, then correct the credit here.'
          : credit.runs_out_at
            ? `At the pace of the last seven days it lasts until ${describeMoment(credit.runs_out_at).replace(/^on /, '')}.`
            : 'Nothing was spent in the last seven days, so there is no forecast.'}{' '}
        Counted since {formatDate(credit.since)}. This is an estimate; the provider’s own number is the right one.
      </p>
    </div>
  )
}

const schema = z.object({
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount, such as 5 or 4.75.'),
  currency: z.enum(['USD', 'INR']),
})

const CURRENCIES = [
  { value: 'USD', label: 'US dollars' },
  { value: 'INR', label: 'Rupees' },
] as const

function CreditForm({ tracked: key, onDone }: { tracked: KeyTracking; onDone: () => void }) {
  const save = useSetCredit(key.provider_id)
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: '',
      currency: key.credit?.currency ?? ('USD' as const),
    },
  })
  const { errors, isSubmitting } = form.formState
  const submit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync(values)
      toast.success('Saved the credit')
      onDone()
    } catch (error) {
      showServerErrors(form, error)
    }
  })
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount" error={errors.amount?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register('amount')}
              inputMode="decimal"
              placeholder="5.00"
              autoComplete="off"
            />
          )}
        </Field>
        <Field label="Currency">
          {(control) => (
            <Controller
              control={form.control}
              name="currency"
              render={({ field }) => (
                <Select
                  {...control}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  options={CURRENCIES}
                />
              )}
            />
          )}
        </Field>
      </div>
      <FormError message={errors.root?.message} />
      <DialogFooter>
        <Button type="submit" variant="primary" pending={isSubmitting}>
          Save credit
        </Button>
        <Button onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
      </DialogFooter>
    </form>
  )
}
