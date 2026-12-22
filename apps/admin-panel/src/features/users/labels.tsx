import type { Schema } from '@quickassist/shared-types'
import type { SelectOption } from '@/components/ui/select'
import { StatusBadge } from '@/components/ui/status-badge'

type RoleName = Schema<'RoleName'>

export const ROLE_LABELS: Record<RoleName, string> = {
  SUPER_ADMIN: 'Super administrator',
  ADMIN: 'Administrator',
  USER: 'User',
}

export const ROLE_OPTIONS: SelectOption<RoleName>[] = [
  { value: 'USER', label: ROLE_LABELS.USER, description: 'Uses the assistant. Cannot open this console.' },
  { value: 'ADMIN', label: ROLE_LABELS.ADMIN, description: 'Runs the console and manages user accounts.' },
  {
    value: 'SUPER_ADMIN',
    label: ROLE_LABELS.SUPER_ADMIN,
    description: 'Can also add administrators and change roles.',
  },
]

export function UserStatusBadge({ status }: { status: Schema<'UserStatus'> }) {
  return status === 'ACTIVE' ? (
    <StatusBadge tone="success">Active</StatusBadge>
  ) : (
    <StatusBadge tone="neutral">Deactivated</StatusBadge>
  )
}
