import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { PRODUCT_NAMES, type Product } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useGivePlan, usePlans } from '@/features/plans/api'
import { formatMoney } from '@/lib/format'

type Props = {
  person: { id: string; name: string }
  product: Product
  onOpenChange: (open: boolean) => void
}

/** Start a paid plan for somebody without an order. */
export function GivePlanDialog({ person, product, onOpenChange }: Props) {
  const plans = usePlans()
  const give = useGivePlan(person.id)
  const [chosen, setChosen] = useState('')
  const [days, setDays] = useState('')
  const [missing, setMissing] = useState(false)
  const paid = plans.data?.filter((plan) => plan.product === product && !plan.is_free) ?? []
  const plan = paid.find((one) => one.id === chosen)
  const daysProblem = days !== '' && !(/^\d{1,4}$/.test(days) && Number(days) >= 1 && Number(days) <= 3660)

  async function submit() {
    if (!plan || daysProblem) return setMissing(!plan)
    await give.mutateAsync({
      plan_id: plan.id,
      days: days === '' ? null : Number(days),
    })
    toast.success(`${plan.name} has started for ${person.name}`)
    onOpenChange(false)
  }

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={`Give ${person.name} a plan`}
      description={`${PRODUCT_NAMES[product]}. It starts now without a payment. A different plan that is running ends; the same plan is made longer.`}
    >
      {plans.data && paid.length === 0 ? (
        <p className="text-sm">
          There is no paid plan for this product yet. Add one under{' '}
          <Link to="/plans" className="underline underline-offset-2">
            Plans & Prices
          </Link>
          .
        </p>
      ) : (
        <form
          className="space-y-5"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            // The message is shown from give.error.
            submit().catch(() => undefined)
          }}
        >
          <Field label="Plan" error={missing && !plan ? 'Choose a plan.' : undefined}>
            {(control) => (
              <Select
                {...control}
                value={chosen}
                onValueChange={setChosen}
                placeholder={plans.isPending ? 'Loading plans' : 'Choose a plan'}
                options={paid.map((one) => ({
                  value: one.id,
                  label: one.name,
                  description: `${formatMoney(one.price)} for ${one.period_days} days`,
                }))}
              />
            )}
          </Field>
          <Field
            label="For how long"
            hint="Empty takes the time of the plan."
            error={daysProblem ? 'Enter 1 to 3,660 days.' : undefined}
          >
            {(control) => (
              <Input
                {...control}
                value={days}
                onChange={(event) => setDays(event.target.value.trim())}
                suffix="days"
                inputMode="numeric"
                placeholder={plan?.period_days ? String(plan.period_days) : undefined}
                autoComplete="off"
                className="max-w-56"
              />
            )}
          </Field>
          <FormError message={give.error?.message ?? plans.error?.message} />
          <DialogFooter>
            <Button type="submit" variant="primary" pending={give.isPending}>
              Give plan
            </Button>
            <Button onClick={() => onOpenChange(false)} disabled={give.isPending}>
              Cancel
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  )
}
