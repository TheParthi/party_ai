import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatNumber } from './lib/format'
import { Button } from './button'

type PaginationProps = {
  page: number
  pageSize: number
  total: number
  /** What is listed, in the plural: "users". */
  noun: string
  onPageChange: (page: number) => void
}

export function Pagination({ page, pageSize, total, noun, onPageChange }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0) return null
  const first = Math.min((page - 1) * pageSize + 1, total)
  const last = Math.min(page * pageSize, total)
  return (
    <nav aria-label={`Pages of ${noun}`} className="flex items-center justify-between gap-4 pt-4 text-sm">
      <p className="text-muted" aria-live="polite">
        {formatNumber(first)} to {formatNumber(last)} of {formatNumber(total)}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            <ChevronLeft aria-hidden />
            Previous
          </Button>
          <Button size="sm" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>
            Next
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </nav>
  )
}
