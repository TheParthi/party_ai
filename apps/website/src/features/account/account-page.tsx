import { Link } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { useOnlinePayment } from '@/components/payment'
import { Problem } from '@/components/problem'
import { Selected } from '@/components/selected'
import { useCurrentUser } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { PaymentDialog } from '../plans/payment-dialog'
import { usePayment, type Payment } from '../plans/use-payment'
import { AccountBar } from './account-bar'
import { useAccount } from './api'
import { Orders, PayButton } from './orders'
import { ProductUse } from './product-use'
import { summaryOf, type Summary } from './summary'
import { YourDownloads } from './your-downloads'

export function Component() {
  usePage('Your account', 'Your plans, what is left of them, your orders and the downloads.', { unlisted: true })
  const { full_name: name } = useCurrentUser()
  const { data, error, refetch, isFetching } = useAccount()
  const online = useOnlinePayment() !== 'OFF'
  const payment = usePayment()

  return (
    <div className="page pb-24">
      <AccountBar name={name} />
      {data ? (
        <>
          <Top {...summaryOf(data, online)} payment={payment} />
          {data.access.map((access) => (
            <ProductUse key={access.product} access={access} />
          ))}
          <Orders orders={data.orders} payment={payment} />
          <YourDownloads />
          <PaymentDialog payment={payment} onClose={payment.close} inAccount />
        </>
      ) : error ? (
        <>
          <h1 className="sr-only">Your account</h1>
          <Problem
            title="Your plans could not be loaded"
            error={error}
            onRetry={() => void refetch()}
            retrying={isFetching}
            className="py-16"
          />
        </>
      ) : (
        <Waiting />
      )}
    </div>
  )
}

function Top({ title, text, action, payment }: Summary & { payment: Payment }) {
  const button = 'h-13 px-6 text-base'
  return (
    <div className="pt-8 pb-14 md:pt-12 md:pb-20">
      <h1 className="max-w-[24ch] type-statement">
        <Selected>{title}</Selected>
      </h1>
      <div className="mt-8 max-w-2xl space-y-6 md:ml-[8%]">
        <p className="text-lg md:text-xl md:leading-normal">{text}</p>
        {action &&
          ('pay' in action ? (
            <PayButton order={action.pay} payment={payment} className={button} />
          ) : (
            <Button asChild variant="primary" className={button}>
              {action.to.startsWith('#') ? (
                <a href={action.to}>{action.label}</a>
              ) : (
                <Link to={action.to}>{action.label}</Link>
              )}
            </Button>
          ))}
      </div>
    </div>
  )
}

function Waiting() {
  return (
    <div>
      <h1 className="sr-only">Your account</h1>
      <LoadingNote>Loading your plans</LoadingNote>
      <div aria-hidden className="space-y-6 pt-12 pb-20">
        <Skeleton className="h-20 max-w-3xl" />
        <Skeleton className="h-6 max-w-xl md:ml-[8%]" />
        <Skeleton className="h-13 w-44 md:ml-[8%]" />
      </div>
      {[0, 1].map((row) => (
        <div key={row} aria-hidden className="grid gap-10 border-t py-12 xl:grid-cols-[17rem_1fr]">
          <Skeleton className="h-28" />
          <div className="grid gap-10 md:grid-cols-3">
            {[0, 1, 2].map((kind) => (
              <Skeleton key={kind} className="h-52" />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
