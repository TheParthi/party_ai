import type { CurrentUser } from '@/lib/session'

/** Mirrors the backend rules so that the console does not offer what would be refused. */
export function permissionsFor(me: CurrentUser, target: Pick<CurrentUser, 'id' | 'role'>) {
  const isSelf = me.id === target.id
  const superAdmin = me.role === 'SUPER_ADMIN'
  const canManage = !isSelf && (superAdmin || (me.role === 'ADMIN' && target.role === 'USER'))
  return {
    canManage,
    canChangeRole: superAdmin && !isSelf,
    /** Why the actions are missing, or null. */
    reason: isSelf
      ? 'self'
      : canManage
        ? null
        : 'Only a super administrator can manage the accounts of administrators.',
  }
}
