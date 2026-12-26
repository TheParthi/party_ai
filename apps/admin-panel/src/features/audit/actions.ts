import { humanize } from '@/lib/format'
import type { AuditEntry } from './api'

/** How each recorded action reads. Add new actions here; unknown ones fall back to their own name. */
export const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.refresh_token_reuse': 'Session ended: old sign-in token used again',
  'auth.password_changed': 'Changed password',
  'auth.google_connected': 'Connected with Google',
  'auth.password_link': 'Sent a link to a new password',
  'auth.password_reset': 'Used the link to a new password',
  'user.created': 'Added user',
  'user.registered': 'Made an account',
  'user.deleted': 'Deleted their account',
  'user.activated': 'Activated user',
  'user.deactivated': 'Deactivated user',
  'user.role_changed': 'Changed role',
  'user.sessions_revoked': 'Signed user out everywhere',
  'user.password_set': 'Set a new password for user',
  'settings.updated': 'Changed system settings',
  'provider.created': 'Added provider',
  'provider.updated': 'Changed provider',
  'provider.enabled': 'Turned provider on',
  'provider.disabled': 'Turned provider off',
  'credential.added': 'Added API key',
  'credential.replaced': 'Replaced API key',
  'credential.rotated': 'Switched API key',
  'credential.revoked': 'Revoked API key',
  'credential.tested': 'Tested provider connection',
  'model.created': 'Added model',
  'model.updated': 'Changed model',
  'model.validated': 'Checked model with provider',
  'route.updated': 'Changed model route',
  'budget.updated': 'Changed budgets',
  'plan.created': 'Added plan',
  'plan.updated': 'Changed plan',
  'plan.deleted': 'Deleted plan',
  'order.placed': 'Ordered a plan',
  'order.settled': 'Settled order',
  'access.given': 'Gave a person more',
  'access.ended': 'Ended what a person was given',
  'ai.enabled': 'Turned AI on',
  'ai.disabled': 'Turned AI off',
}

export function actionLabel(action: string, outcome: 'SUCCESS' | 'FAILURE' = 'SUCCESS') {
  if (action === 'auth.login' && outcome === 'FAILURE') return 'Failed to sign in'
  return ACTION_LABELS[action] ?? humanize(action)
}

/** Who did it. Nothing tells any more who somebody was that has deleted their account. */
export const actorOf = ({ actor_id, actor_email }: AuditEntry) =>
  actor_email ?? (actor_id ? 'Deleted account' : 'System')

export type Detail = { label: string; value: string }

/** Turn the recorded facts into lines: { changes: { timezone: { from, to } } } becomes "Timezone: A to B". */
export function describeDetails(details: Record<string, unknown> | null): Detail[] {
  if (!details) return []
  // A plain change of one value, such as a role.
  if (isChange(details)) return [{ label: 'Change', value: describeChange(details) }]
  return Object.entries(details).flatMap(([key, value]): Detail[] => {
    if (key === 'changes' && isRecord(value)) return describeDetails(value)
    if (isRecord(value) && isChange(value)) return [{ label: humanize(key), value: describeChange(value) }]
    return [{ label: humanize(key), value: show(value) }]
  })
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isChange = (value: Record<string, unknown>) =>
  Object.keys(value).length === 2 && 'from' in value && 'to' in value

const describeChange = (value: Record<string, unknown>) => `${show(value.from)} to ${show(value.to)}`

function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'nothing'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value)) return value.length ? value.map(show).join('; ') : 'nothing'
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([key, part]) => `${humanize(key)}: ${show(part)}`)
      .join(', ')
  }
  const text = String(value)
  return /^[A-Z]+(_[A-Z]+)+$|^[a-z]+(_[a-z]+)+$|^(USER|ADMIN)$/.test(text) ? humanize(text) : text
}
