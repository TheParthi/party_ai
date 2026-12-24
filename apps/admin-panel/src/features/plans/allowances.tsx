import type { ProductAccess } from '@quickassist/ui/lib/allowance'

export { Allowances, periodOf } from '@quickassist/ui/allowances'

/** Where somebody's limits come from. */
export function planNameOf({ source, plan_name }: ProductAccess) {
  switch (source) {
    case 'ADMINISTRATOR':
      return 'Administrator, no limits'
    case 'FREE_FOR_ALL':
      return 'Free for everybody'
    case 'GIVEN':
      return 'Limits lifted'
    case 'NONE':
      return 'No plan'
    default:
      return plan_name ?? 'No plan'
  }
}
