import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { PRODUCT_NAMES } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import { Field, FormError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useSettleOrder, type Order } from '@/features/plans/api'
import { showServerErrors } from '@/lib/forms'
import { countOf, formatMoney } from '@/lib/format'

type Props = {
  order: Order
  paid: boolean
  onOpenChange: (open: boolean) => void
}

const schema = z.object({
  reference: z.string().trim().max(120, 'Use at most 120 characters.'),
})

/** Confirm that the money has arrived, or turn an order down. */
export function SettleDialog({ order, paid, onOpenChange }: Props) {
  const settle = useSettleOrder(order.id)
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { reference: '' },
  })
  const { errors, isSubmitting } = form.formState
  const product = PRODUCT_NAMES[order.product]

  const submit = form.handleSubmit(async ({ reference }) => {
    try {
      await settle.mutateAsync({ paid, reference })
      toast.success(
        paid ? `${order.plan_name} has started for ${order.user_name}` : `Declined the order of ${order.user_name}`,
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
      title={
        paid ? `Has ${order.user_name} paid ${formatMoney(order.price)}?` : `Decline the order of ${order.user_name}?`
      }
      description={
        paid
          ? `The plan ${order.plan_name} of the ${product} starts now and lasts ${countOf(order.period_days, 'day')}. Look at your account first. This is only for money that was paid to you directly: what is paid on the website, Party confirms itself.`
          : `The plan ${order.plan_name} of the ${product} does not start. They see that it was declined, and can order again.`
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field
          label={paid ? 'Number of the payment' : 'Reason'}
          optional
          hint="They see this on their account page."
          error={errors.reference?.message}
        >
          {(control) => <Input {...control} {...form.register('reference')} autoComplete="off" />}
        </Field>
        <FormError message={errors.root?.message} />
        <DialogFooter>
          <Button type="submit" variant={paid ? 'primary' : 'danger'} pending={isSubmitting}>
            {paid ? 'Confirm payment' : 'Decline order'}
          </Button>
          <Button onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
