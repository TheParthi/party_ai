import { Link, useParams } from 'react-router'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FactList, PageHeader, Section } from '@/components/ui/page'
import { LoadingNote, Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState, Notice } from '@/components/ui/states'
import type { Schema } from '@quickassist/shared-types'
import { formatAgo, formatDate, formatDateTime } from '@/lib/format'
import { ApiError } from '@/lib/http'
import { useCurrentUser } from '@/lib/session'
import { useUser, type UserDetail } from './api'
import { describeSession } from './device'
import { ROLE_LABELS, UserStatusBadge } from './labels'
import { permissionsFor } from './permissions'
import { UserAccessSection } from './user-access'
import { UserActions } from './user-actions'

const BACK = { to: '/users', label: 'Users' }

export function Component() {
  const { userId = '' } = useParams()
  const { data, error, refetch, isFetching } = useUser(userId)
  if (data) return <UserView user={data} />
  return (
    <>
      <PageHeader title="User" back={BACK} />
      {error instanceof ApiError && [404, 422].includes(error.status) ? (
        <EmptyState title="This user does not exist">
          The link may be wrong. Find the person in the list of users.
        </EmptyState>
      ) : error ? (
        <ErrorState
          title="This user could not be loaded"
          error={error}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <div className="space-y-3 border-t pt-5">
          <LoadingNote>Loading the user</LoadingNote>
          <Skeleton className="w-1/2" />
          <Skeleton className="w-1/3" />
          <Skeleton className="w-2/5" />
        </div>
      )}
    </>
  )
}

function UserView({ user }: { user: UserDetail }) {
  const { canManage, canChangeRole, reason } = permissionsFor(useCurrentUser(), user)
  return (
    <>
      <PageHeader
        title={user.full_name}
        description={user.email}
        back={BACK}
        actions={canManage && <UserActions user={user} canChangeRole={canChangeRole} />}
      />
      {reason && (
        <Notice>
          {reason === 'self' ? (
            <>
              This is your own account. Change your name or password in{' '}
              <Link to="/settings" className="underline underline-offset-2">
                Settings
              </Link>
              . Another super administrator has to change your role or status.
            </>
          ) : (
            reason
          )}
        </Notice>
      )}
      <Section split title="Account">
        <FactList
          className="-mt-2.5 max-w-2xl"
          facts={[
            {
              label: 'Status',
              value: <UserStatusBadge status={user.status} />,
            },
            { label: 'Role', value: ROLE_LABELS[user.role] },
            {
              label: 'Last signed in',
              value: user.last_login_at ? formatDateTime(user.last_login_at) : 'Never',
            },
            { label: 'Added', value: formatDate(user.created_at) },
          ]}
        />
      </Section>
      <UserAccessSection person={{ id: user.id, name: user.full_name }} />
      <Section split title="Active sessions" description="Browsers and devices where this person is signed in now.">
        <DataTable
          caption="Active sessions"
          columns={SESSION_COLUMNS}
          rows={user.active_sessions}
          rowKey={(session) => session.id}
          empty={<EmptyState title="Not signed in anywhere" className="pt-0" />}
        />
      </Section>
    </>
  )
}

const SESSION_COLUMNS: Column<Schema<'SessionOut'>>[] = [
  {
    id: 'device',
    header: 'Device',
    cell: (session) => (
      <>
        <span title={session.user_agent ?? undefined}>{describeSession(session)}</span>
        <span className="block text-xs text-muted sm:hidden">{session.ip_address}</span>
      </>
    ),
  },
  {
    id: 'ip',
    header: 'IP address',
    hideBelow: 'sm',
    cell: (session) => session.ip_address ?? 'Unknown',
  },
  {
    id: 'started',
    header: 'Signed in',
    align: 'right',
    hideBelow: 'md',
    cell: (session) => formatDateTime(session.created_at),
  },
  {
    id: 'seen',
    header: 'Last seen',
    align: 'right',
    cell: (session) => formatAgo(session.last_seen_at),
  },
]
