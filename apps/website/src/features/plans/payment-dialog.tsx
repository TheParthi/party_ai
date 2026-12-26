/** What came of a payment. It opens when the window of Razorpay is gone. */
import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { Dialog, DialogFooter } from '@quickassist/ui/dialog'
import { formatDate } from '@quickassist/ui/lib/format'
import { MailTo } from '@/components/links'
import { useAccount, type Order } from '../account/api'
import { PRODUCTS, useSite } from '../site/api'
import { formatPrice } from '@quickassist/ui/lib/plans'
import type { Payment } from './use-payment'

type PaymentDialogProps = {
  payment: Payment
  onClose: () => void
  /** The dialog lies over the account already, so nothing has to lead there. */
  inAccount?: boolean
}

export function PaymentDialog({ payment, onClose, inAccount }: PaymentDialogProps) {
  const { stage, order } = payment
  const frame = (title: string, children: ReactNode, description?: string) => (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} description={description}>
      <div className="space-y-4">{children}</div>
    </Dialog>
  )
  const again = order && (
    <Button variant="primary" className="h-12 px-6" onClick={() => void payment.pay(() => Promise.resolve(order))}>
      Pay {formatPrice(order.price)}
    </Button>
  )
  const later = (label: string) => (
    <Button className="h-12 px-6" onClick={onClose}>
      {label}
    </Button>
  )

  switch (stage.name) {
    case 'checking':
      return frame(
        'Checking your payment',
        <p role="status" className="flex items-start gap-3">
          <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin text-signal" />
          We ask Razorpay whether the money has arrived. This takes a few seconds.
        </p>,
      )
    case 'paid':
      return frame(
        `${stage.order.plan_name} is running`,
        <Paid order={stage.order} onClose={onClose} inAccount={inAccount} />,
        `${PRODUCTS[stage.order.product].name}, ${formatPrice(stage.order.price)} paid`,
      )
    case 'on-its-way':
      return frame(
        'Your payment is on its way',
        <>
          <p>
            Razorpay has reported it, and we wait for the money. Your plan starts by itself as soon as it has arrived.
            Please do not pay again.
          </p>
          <PaymentNumber id={stage.paymentId} />
          <DialogFooter>{later('Close')}</DialogFooter>
        </>,
      )
    case 'refused':
      return frame(
        'This payment could not be confirmed',
        <>
          <p>
            Your plan has not started. If money has left your account, <Tell /> and give us this number.
          </p>
          <PaymentNumber id={stage.paymentId} />
          <DialogFooter>{later('Close')}</DialogFooter>
        </>,
      )
    case 'not-paid':
      return frame(
        stage.reason ? 'The payment did not go through' : 'You have not paid yet',
        <>
          {stage.reason && <p>{stage.reason}</p>}
          <p>Your order waits in your account until you pay it or take it back.</p>
          <p className="text-muted">
            Have you already approved it in your bank or UPI app? Then do not pay again. Your plan starts by itself when
            the money has arrived.
          </p>
          <DialogFooter>
            {again}
            {later('Not now')}
          </DialogFooter>
        </>,
      )
    case 'not-started':
      return frame(
        'The payment could not be started',
        <>
          <p role="alert">{stage.reason}</p>
          <DialogFooter>
            {again}
            {later('Not now')}
          </DialogFooter>
        </>,
      )
    default:
      return null
  }
}

function Paid({ order, onClose, inAccount }: { order: Order; onClose: () => void; inAccount?: boolean }) {
  const access = useAccount().data?.access.find((one) => one.product === order.product)
  const until = access?.source === 'PAID' && access.plan_name === order.plan_name && access.ends_at
  return (
    <>
      <p>
        {until ? `You have it until ${formatDate(until)}. ` : `You have it for ${order.period_days} days. `}
        It does not renew by itself.
      </p>
      <PaymentNumber id={order.razorpay_payment_id} />
      <DialogFooter>
        {inAccount ? (
          <Button variant="primary" className="h-12 px-6" onClick={onClose}>
            Done
          </Button>
        ) : (
          <Button asChild variant="primary" className="h-12 px-6">
            <Link to="/account">Go to your account</Link>
          </Button>
        )}
        <Button asChild className="h-12 px-6">
          <Link to="/download">Get Party</Link>
        </Button>
      </DialogFooter>
    </>
  )
}

const PaymentNumber = ({ id }: { id: string | null }) =>
  id && (
    <p className="rounded-control bg-under px-4 py-3">
      <span className="text-muted">Payment number</span> <span className="wrap-anywhere select-all">{id}</span>
    </p>
  )

function Tell() {
  const email = useSite().data?.support_email
  if (!email) return 'keep the message of your bank'
  return (
    <>
      write to <MailTo email={email} />
    </>
  )
}
