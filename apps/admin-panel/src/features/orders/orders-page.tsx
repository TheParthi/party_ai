import { useState } from 'react'
import { Link } from 'react-router'
import { PRODUCT_NAMES } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/states'
import { StatusBadge, type StatusTone } from '@/components/ui/status-badge'
import { useOrders, type Order } from '@/features/plans/api'
import { countOf, formatAgo, formatDateTime, formatMoney } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { SettleDialog } from './settle-dialog'

const PAGE_SIZE = 25
const STATUS: Record<Order['status'], { label: string; tone: StatusTone }> = {
  PENDING: { label: 'Waiting for payment', tone: 'warning' },
  PAID: { label: 'Paid', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  CANCELLED: { label: 'Cancelled by the person', tone: 'neutral' },
}
const STATUSES = Object.keys(STATUS) as Order['status'][]
const OPTIONS = STATUSES.map((value) => ({
  value,
  label: STATUS[value].label,
}))

export function Component() {
  const list = useListParams(PAGE_SIZE)
  const status = list.pick('status', STATUSES)
  const query = useOrders({ status, limit: PAGE_SIZE, offset: list.offset })
  const [settling, setSettling] = useState<{
    order: Order
    paid: boolean
  } | null>(null)

  const columns: Column<Order>[] = [
    {
      id: 'person',
      header: 'Person',
      cell: (order) => (
        <>
          <Person order={order} />
          <span className="block text-xs text-muted md:hidden">{whatOf(order)}</span>
          <span className="block text-xs tabular-nums sm:hidden">{formatMoney(order.price)}</span>
        </>
      ),
    },
    {
      id: 'plan',
      header: 'Plan',
      hideBelow: 'md',
      cell: (order) => (
        <>
          {order.plan_name}
          <span className="block text-xs text-muted">
            {PRODUCT_NAMES[order.product]}, {countOf(order.period_days, 'day')}
          </span>
        </>
      ),
    },
    {
      id: 'price',
      header: 'Price',
      hideBelow: 'sm',
      align: 'right',
      cell: (order) => formatMoney(order.price),
    },
    {
      id: 'ordered',
      header: 'Ordered',
      align: 'right',
      hideBelow: 'sm',
      cell: (order) => <span title={formatDateTime(order.created_at)}>{formatAgo(order.created_at)}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (order) =>
        order.status === 'PENDING' ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                aria-label={`Confirm the payment of ${order.user_name}`}
                onClick={() => setSettling({ order, paid: true })}
              >
                Confirm payment
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Decline the order of ${order.user_name}`}
                onClick={() => setSettling({ order, paid: false })}
              >
                Decline
              </Button>
            </div>
            {order.payment_started_at && (
              <span className="mt-1 block text-xs text-muted" title={formatDateTime(order.payment_started_at)}>
                Began to pay on the website {formatAgo(order.payment_started_at)}
              </span>
            )}
          </>
        ) : (
          <>
            <StatusBadge tone={STATUS[order.status].tone} className="whitespace-normal">
              {STATUS[order.status].label}
            </StatusBadge>
            {order.razorpay_payment_id && (
              <span className="block text-xs wrap-anywhere text-muted">Razorpay {order.razorpay_payment_id}</span>
            )}
            {order.reference && <span className="block text-xs wrap-anywhere text-muted">{order.reference}</span>}
          </>
        ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Orders"
        description="An order that is paid on the website starts by itself. When somebody pays you directly, confirm the order as soon as the money has arrived; the plan starts at that moment."
      />
      <div>
        <div className="pb-5">
          <Select
            aria-label="Status"
            value={status}
            onValueChange={(next) => list.setFilters({ status: next })}
            options={OPTIONS}
            emptyLabel="All orders"
            className="sm:w-60"
          />
        </div>
        <DataTable
          caption="Orders"
          columns={columns}
          rows={query.data?.items}
          rowKey={(order) => order.id}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          stale={query.isPlaceholderData}
          empty={
            <div className="border-t">
              {list.page > 1 ? (
                <EmptyState
                  title="This page is past the last order"
                  action={<Button onClick={() => list.setPage(1)}>Go to the first page</Button>}
                />
              ) : status ? (
                <EmptyState
                  title={status === 'PENDING' ? 'No order is waiting' : 'No order has this status'}
                  action={<Button onClick={list.clear}>Show all orders</Button>}
                />
              ) : (
                <EmptyState title="Nobody has ordered yet">
                  Orders appear here as soon as somebody chooses a paid plan on the website. Which plans they see is set
                  under{' '}
                  <Link to="/plans" className="text-ink underline underline-offset-2">
                    Plans & Prices
                  </Link>
                  .
                </EmptyState>
              )}
            </div>
          }
        />
        <Pagination
          page={list.page}
          pageSize={PAGE_SIZE}
          total={query.data?.total ?? 0}
          noun="orders"
          onPageChange={list.setPage}
        />
      </div>
      {settling && <SettleDialog {...settling} onOpenChange={(open) => !open && setSettling(null)} />}
    </>
  )
}

/** Somebody who has deleted their account has no page and no address any more. The order stays for the books. */
function Person({ order }: { order: Order }) {
  if (order.user_email.endsWith('@deleted.invalid')) return <span className="font-medium">{order.user_name}</span>
  return (
    <>
      <Link
        to={`/users/${order.user_id}`}
        className="touch-link font-medium wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
      >
        {order.user_name}
      </Link>
      <span className="block text-xs wrap-anywhere text-muted">{order.user_email}</span>
    </>
  )
}

const whatOf = (order: Order) =>
  `${order.plan_name}, ${PRODUCT_NAMES[order.product]}, ${countOf(order.period_days, 'day')}`
