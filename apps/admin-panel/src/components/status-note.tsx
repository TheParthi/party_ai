import { StatusBadge, type StatusTone } from '@/components/ui/status-badge'

type Props = {
  tone: StatusTone
  title: string
  /** What it means, and what helps. */
  children: string
}

/** How something outside of Party stands, such as the payments or the mail server. */
export function StatusNote({ tone, title, children }: Props) {
  return (
    <div role="status" className="space-y-1">
      <StatusBadge tone={tone} className="font-medium">
        {title}
      </StatusBadge>
      <p className="max-w-prose text-sm wrap-anywhere text-muted">{children}</p>
    </div>
  )
}
