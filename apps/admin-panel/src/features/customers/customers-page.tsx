import { Link } from 'react-router'
import { PRODUCT_NAMES, PRODUCTS, type Product } from '@quickassist/ui/lib/allowance'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Allowances, periodOf, planNameOf } from '@/features/plans/allowances'
import { useCustomers, type Customer } from '@/features/plans/api'
import { countOf, formatAgo, formatMoney } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 10

export function Component() {
  const list = useListParams(PAGE_SIZE)
  const search = list.get('search')
  const query = useCustomers({ search, limit: PAGE_SIZE, offset: list.offset })
  return (
    <>
      <PageHeader
        title="Customers"
        description="How much each person has used of what they may use, and when it runs out at their pace. Open a person to give them more."
      />
      <div>
        <SearchInput
          label="Search customers"
          placeholder="Name or email"
          value={search}
          onSearch={(next) => list.setFilters({ search: next })}
          className="mb-5 sm:max-w-md"
        />
        {query.data ? (
          query.data.items.length > 0 ? (
            <ul
              aria-label="Customers"
              aria-busy={query.isPlaceholderData || undefined}
              className={cn('border-t', query.isPlaceholderData && 'opacity-60')}
            >
              {query.data.items.map((customer) => (
                <CustomerRow key={customer.id} customer={customer} />
              ))}
            </ul>
          ) : (
            <div className="border-t">
              {search ? (
                <EmptyState
                  title="Nobody matches this search"
                  action={<Button onClick={list.clear}>Clear search</Button>}
                />
              ) : (
                <EmptyState
                  title="This page is past the last person"
                  action={<Button onClick={() => list.setPage(1)}>Go to the first page</Button>}
                />
              )}
            </div>
          )
        ) : query.error ? (
          <ErrorState
            title="The customers could not be loaded"
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        ) : (
          <div className="space-y-4 border-t pt-5">
            <LoadingNote>Loading the customers</LoadingNote>
            {[1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-28" />
            ))}
          </div>
        )}
        <Pagination
          page={list.page}
          pageSize={PAGE_SIZE}
          total={query.data?.total ?? 0}
          noun="people"
          onPageChange={list.setPage}
        />
      </div>
    </>
  )
}

function CustomerRow({ customer }: { customer: Customer }) {
  return (
    <li className="grid gap-x-10 gap-y-5 border-b py-5 sm:grid-cols-2 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-1 text-sm sm:max-lg:col-span-2">
        <h2 className="text-base font-medium">
          <Link
            to={`/users/${customer.id}`}
            className="touch-link wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink"
          >
            {customer.full_name}
          </Link>
        </h2>
        <p className="wrap-anywhere text-muted">{customer.email}</p>
        <p className="pt-1 tabular-nums">
          {customer.requests > 0
            ? `${countOf(customer.requests, 'request')}, about ${formatMoney(customer.cost)} in 30 days`
            : 'No request in 30 days'}
        </p>
        <p className="text-muted">
          {customer.last_asked_at ? `Last asked ${formatAgo(customer.last_asked_at)}` : 'Has never asked'}
        </p>
      </div>
      {PRODUCTS.map((product) => (
        <ProductUse key={product} customer={customer} product={product} />
      ))}
    </li>
  )
}

function ProductUse({ customer, product }: { customer: Customer; product: Product }) {
  const access = customer.access.find((one) => one.product === product)
  if (!access) return null
  const period = periodOf(access)
  return (
    <section aria-label={`${PRODUCT_NAMES[product]} of ${customer.full_name}`} className="space-y-3">
      <div className="text-sm">
        <h3 className="font-medium">{PRODUCT_NAMES[product]}</h3>
        <p className="text-muted">
          {planNameOf(access)}
          {period && `. ${period}`}
        </p>
      </div>
      <Allowances access={access} product={PRODUCT_NAMES[product]} />
    </section>
  )
}
