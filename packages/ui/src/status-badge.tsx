import type { ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleDashed, CircleMinus, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cn } from './lib/utils'

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'pending'

const TONES: Record<StatusTone, { icon: LucideIcon; color: string }> = {
  success: { icon: CircleCheck, color: 'text-success' },
  warning: { icon: TriangleAlert, color: 'text-warning' },
  danger: { icon: CircleAlert, color: 'text-danger' },
  /** Switched off on purpose. */
  neutral: { icon: CircleMinus, color: 'text-muted' },
  /** Not known yet. */
  pending: { icon: CircleDashed, color: 'text-muted' },
}

type StatusBadgeProps = { tone: StatusTone; icon?: LucideIcon; children: ReactNode; className?: string }

/** A state as an icon and words. The colour only repeats what the words say. */
export function StatusBadge({ tone, icon, children, className }: StatusBadgeProps) {
  const { icon: toneIcon, color } = TONES[tone]
  const Icon = icon ?? toneIcon
  return (
    <span className={cn('inline-flex items-baseline gap-1.5 text-sm whitespace-nowrap', className)}>
      <Icon aria-hidden className={cn('size-4 shrink-0 self-center', color)} />
      {children}
    </span>
  )
}
