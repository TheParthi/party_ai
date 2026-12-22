import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { SearchInput } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page'
import { Pagination } from '@/components/ui/pagination'
import { Select } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/states'
import { formatAgo, formatDate } from '@/lib/format'
import { useListParams } from '@/lib/use-list-params'
import { AddUserDialog } from './add-user-dialog'
import { useUsers, type User } from './api'
import { ROLE_LABELS, ROLE_OPTIONS, UserStatusBadge } from './labels'

const PAGE_SIZE = 25
const ROLES = ROLE_OPTIONS.map(({ value, label }) => ({ value, label }))
const STATUSES = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'DISABLED', label: 'Deactivated' },
] as const

const COLUMNS: Column<User>[] = [
  {
    id: 'user',
    header: 'User',
    cell: (user) => (
      <>
        <Link to={`/users/${user.id}`} className="touch-link font-medium wrap-anywhere underline decoration-control underline-offset-3 hover:decoration-ink">
          {user.full_name}
        </Link>
        <span className="block text-xs wrap-anywhere text-muted">{user.email}</span>
        <span className="block text-xs text-muted sm:hidden">{ROLE_LABELS[user.role]}</span>
      </>
    ),
  },
  { id: 'role', header: 'Role', hideBelow: 'sm', cell: (user) => ROLE_LABELS[user.role] },
  { id: 'status', header: 'Status', cell: (user) => <UserStatusBadge status={user.status} /> },
  {
    id: 'signed-in',
    header: 'Last signed in',
    align: 'right',
    hideBelow: 'md',
    cell: (user) => (user.last_login_at ? formatAgo(user.last_login_at) : <span className="text-muted">Never</span>),
  },
  { id: 'added', header: 'Added', align: 'right', hideBelow: 'lg', cell: (user) => formatDate(user.created_at) },
]

export function Component() {
  const [adding, setAdding] = useState(false)
  const list = useListParams(PAGE_SIZE)
  const filters = {
    search: list.get('search'),
    role: list.pick('role', ['USER', 'ADMIN', 'SUPER_ADMIN']),
    status: list.pick('status', ['ACTIVE', 'DISABLED']),
  }
  const filtered = Object.values(filters).some(Boolean)
  const query = useUsers({ ...filters, limit: PAGE_SIZE, offset: list.offset })
  const total = query.data?.total ?? 0

  return (
    <>
      <PageHeader
        title="Users"
        description="Everyone who can use the assistant or this console."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden />
            Add user
          </Button>
        }
      />
      <div>
        <div className="grid grid-cols-2 gap-3 pb-5 sm:grid-cols-[minmax(0,1fr)_12rem_10rem]">
          <SearchInput
            label="Search users"
            placeholder="Name or email"
            value={filters.search}
            onSearch={(search) => list.setFilters({ search })}
            className="max-sm:col-span-2"
          />
          <Select
            aria-label="Role"
            value={filters.role}
            onValueChange={(role) => list.setFilters({ role })}
            options={ROLES}
            emptyLabel="All roles"
          />
          <Select
            aria-label="Status"
            value={filters.status}
            onValueChange={(status) => list.setFilters({ status })}
            options={STATUSES}
            emptyLabel="Any status"
          />
        </div>
        <DataTable
          caption="Users"
          columns={COLUMNS}
          rows={query.data?.items}
          rowKey={(user) => user.id}
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          stale={query.isPlaceholderData}
          empty={
            filtered ? (
              <EmptyState
                title="No user matches these filters"
                action={<Button onClick={list.clear}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                title="This page is past the last user"
                action={<Button onClick={() => list.setPage(1)}>Go to the first page</Button>}
              />
            )
          }
        />
        <Pagination page={list.page} pageSize={PAGE_SIZE} total={total} noun="users" onPageChange={list.setPage} />
      </div>
      <AddUserDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}
