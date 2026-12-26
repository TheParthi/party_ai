/** The receipt of a paid order: a sheet on the screen, and the one page that is made for paper. */
import type { ReactNode } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Button } from '@quickassist/ui/button'
import { formatDate } from '@quickassist/ui/lib/format'
import { LoadingNote, Skeleton } from '@quickassist/ui/skeleton'
import { Brand } from '@/app/brand'
import { NotFoundPage } from '@/app/route-error'
import { useOnlinePayment } from '@/components/payment'
import { Problem } from '@/components/problem'
import { useCurrentUser } from '@/lib/session'
import { usePage } from '@/lib/use-page'
import { formatPrice } from '@quickassist/ui/lib/plans'
import { PRODUCTS, useSite, type PublicSite } from '../site/api'
import { useAccount, type Order } from './api'

export function Component() {
  const { id } = useParams()
  const account = useAccount()
  const site = useSite()
  const order = account.data?.orders.find((one) => one.id === id)
  if (account.data && site.data) {
    if (order?.status !== 'PAID') return <NotFoundPage />
    return <Receipt order={order} site={site.data} />
  }
  const error = account.error ?? site.error
  return (
    <div className="page py-20">
      {error ? (
        <Problem
          title="The receipt could not be loaded"
          error={error}
          onRetry={() => void Promise.all([account.refetch(), site.refetch()])}
          retrying={account.isFetching || site.isFetching}
        />
      ) : (
        <>
          <LoadingNote>Loading the receipt</LoadingNote>
          <Skeleton className="h-160 max-w-3xl" />
        </>
      )}
    </div>
  )
}

function Receipt({ order, site }: { order: Order; site: PublicSite }) {
  const { full_name: name, email } = useCurrentUser()
  const isTest = useOnlinePayment() === 'TEST' && order.razorpay_payment_id !== null
  const paidOn = formatDate(order.settled_at ?? order.created_at)
  const price = formatPrice(order.price)
  // It is also the name of the file when somebody saves it.
  usePage(`Receipt ${paidOn}`, 'What you paid for, when and to whom.', { unlisted: true })
  return (
    <div className="page pt-6 pb-28 print:p-0">
      <div className="flex max-w-3xl flex-wrap items-center justify-between gap-4 print:hidden">
        <Link to="/account" className="link inline-flex min-h-11 items-center gap-2">
          <ArrowLeft aria-hidden className="size-5" />
          Your account
        </Link>
        <Button className="h-11 px-5" onClick={() => window.print()}>
          <Printer aria-hidden />
          Print or save as PDF
        </Button>
      </div>
      <article className="mt-5 max-w-3xl space-y-10 rounded-layer border border-control/60 bg-sheet p-6 sm:p-10 print:m-0 print:max-w-none print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <Brand />
          <div className="ml-auto text-right">
            <h1 className="type-figure">Receipt</h1>
            <p className="mt-1.5 text-muted">Paid on {paidOn}</p>
          </div>
        </header>
        <div className="grid gap-8 sm:grid-cols-2">
          <Side title="Paid to">
            {[site.business_name || 'Party', site.business_address, site.support_email, site.support_phone]
              .filter(Boolean)
              .join('\n')}
          </Side>
          <Side title="Paid by">{`${name}\n${email}`}</Side>
        </div>
        <table className="w-full border-collapse text-left">
          <thead className="sr-only">
            <tr>
              <th scope="col">What</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-y">
              <td className="py-4 pr-6 align-top">
                <span className="block font-semibold">
                  {order.plan_name} for the {PRODUCTS[order.product].inText}
                </span>
                <span className="block text-muted">{order.period_days} days</span>
              </td>
              <td className="py-4 text-right align-top tabular-nums">{price}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr className="text-xl font-semibold">
              <th scope="row" className="py-4 pr-6">
                Paid
              </th>
              <td className="py-4 text-right tabular-nums">{price}</td>
            </tr>
          </tfoot>
        </table>
        <dl className="space-y-1.5">
          {order.razorpay_payment_id && <Row name="Payment number">{order.razorpay_payment_id}</Row>}
          {order.reference && <Row name="Reference">{order.reference}</Row>}
          <Row name="Order number">{order.id}</Row>
          <Row name="Ordered on">{formatDate(order.created_at)}</Row>
        </dl>
        <p className="text-sm text-muted">
          {isTest && 'Paid with the test keys of Razorpay: no real money was taken. '}
          This is a receipt, not a tax invoice.
        </p>
      </article>
    </div>
  )
}

const Side = ({ title, children }: { title: string; children: string }) => (
  <div>
    <h2 className="text-sm text-muted">{title}</h2>
    <p className="mt-1 whitespace-pre-line wrap-anywhere">{children}</p>
  </div>
)

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="grid gap-x-6 sm:grid-cols-[9rem_minmax(0,1fr)]">
    <dt className="text-muted">{name}</dt>
    <dd className="wrap-anywhere">{children}</dd>
  </div>
)
