import type { ReactNode } from 'react'
import { CircleAlert, RotateCw, TriangleAlert } from 'lucide-react'
import { ApiError } from './lib/http'
import { cn } from './lib/utils'
import { Button } from './button'

type EmptyStateProps = {
  title: string
  /** What will fill this place, or what to do next. */
  children?: ReactNode
  action?: ReactNode
  className?: string
}

export function EmptyState({ title, children, action, className }: EmptyStateProps) {
  return (
    <div className={cn('max-w-prose space-y-1 py-6', className)}>
      <p className="font-medium">{title}</p>
      {children && <div className="text-sm text-muted">{children}</div>}
      {action && <div className="pt-3">{action}</div>}
    </div>
  )
}

type ErrorStateProps = {
  /** What could not be shown, such as "Users could not be loaded". */
  title: string
  error: unknown
  /** Replaces the error's own message. */
  message?: string
  onRetry?: () => void
  retrying?: boolean
  /** What helps better than trying again, shown before it. */
  action?: ReactNode
  className?: string
}

export function ErrorState({ title, error, message, onRetry, retrying, action, className }: ErrorStateProps) {
  const reason = message ?? (error instanceof ApiError ? error.message : 'Something went wrong in this page.')
  const requestId = error instanceof ApiError ? error.requestId : null
  return (
    <div role="alert" className={cn('max-w-prose space-y-1 py-6', className)}>
      <p className="flex items-center gap-2 font-medium">
        <CircleAlert aria-hidden className="size-5 shrink-0 text-danger" />
        {title}
      </p>
      <p className="text-sm">{reason}</p>
      {requestId && <p className="text-sm wrap-anywhere text-muted">Request ID for the logs: {requestId}</p>}
      {(onRetry || action) && (
        <div className="flex flex-wrap gap-2 pt-3">
          {action}
          {onRetry && (
            <Button onClick={onRetry} pending={retrying}>
              {!retrying && <RotateCw aria-hidden />}
              Try again
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

type NoticeProps = { tone?: 'neutral' | 'warning'; children: ReactNode; className?: string }

/** A short remark that stays on the page. */
export function Notice({ tone = 'neutral', children, className }: NoticeProps) {
  return (
    <div className={cn('flex items-start gap-2.5 rounded-control bg-sunken px-3.5 py-2.5 text-sm', className)}>
      {tone === 'warning' && <TriangleAlert aria-hidden className="mt-0.75 size-4 shrink-0 text-warning" />}
      <div className="min-w-0">{children}</div>
    </div>
  )
}
