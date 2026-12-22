import { Fragment, useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ErrorState } from './states'
import { LoadingNote, Skeleton } from './skeleton'

export type Column<Row> = {
  id: string
  header: string
  cell: (row: Row) => ReactNode
  /** Right for amounts and counts. */
  align?: 'left' | 'right'
  /** Leave the column out below this width. Repeat what matters under the first cell or in `detail`. */
  hideBelow?: 'sm' | 'md' | 'lg'
  className?: string
}

type DataTableProps<Row> = {
  /** Names the table for screen readers. */
  caption: string
  columns: Column<Row>[]
  /** Undefined while the first page is loading. */
  rows: Row[] | undefined
  rowKey: (row: Row) => string
  /** Shown when there are no rows. Tell an empty system apart from a filter without matches. */
  empty: ReactNode
  error?: unknown
  onRetry?: () => void
  retrying?: boolean
  /** The rows belong to the previous page or filter. */
  stale?: boolean
  /** Adds a button to each row that opens this below it. */
  detail?: (row: Row) => ReactNode
  /** Names a row in the label of that button. */
  rowLabel?: (row: Row) => string
  loadingRows?: number
}

const HIDE = { sm: 'max-sm:hidden', md: 'max-md:hidden', lg: 'max-lg:hidden' }

export function DataTable<Row>(props: DataTableProps<Row>) {
  const { caption, columns, rows, rowKey, empty, error, onRetry, retrying, stale, detail, loadingRows = 5 } = props
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set())
  const baseId = useId()

  if (error && !rows) {
    return <ErrorState title={`${caption} could not be loaded`} error={error} onRetry={onRetry} retrying={retrying} />
  }
  if (rows?.length === 0) return empty

  function toggle(key: string) {
    const next = new Set(openRows)
    if (!next.delete(key)) next.add(key)
    setOpenRows(next)
  }
  const cellClass = (column: Column<Row>) =>
    cn('px-3 py-3 align-top first:pl-0 last:pr-0', column.align === 'right' && 'text-right tabular-nums', column.hideBelow && HIDE[column.hideBelow], column.className)

  return (
    <div className="overflow-x-auto" aria-busy={!rows || stale || undefined}>
      {!rows && <LoadingNote>{`Loading ${caption.toLowerCase()}`}</LoadingNote>}
      <table className={cn('w-full border-collapse text-sm transition-opacity', stale && 'opacity-60')}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-control text-left">
            {detail && (
              <th scope="col" className="w-9">
                <span className="sr-only">Details</span>
              </th>
            )}
            {columns.map((column) => (
              <th key={column.id} scope="col" className={cn(cellClass(column), 'py-2 font-medium text-muted')}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {!rows &&
            Array.from({ length: loadingRows }, (_, index) => (
              <tr key={index} className="border-b">
                {detail && <td />}
                {columns.map((column, position) => (
                  <td key={column.id} className={cellClass(column)}>
                    <Skeleton className={cn('my-1', position === 0 ? 'w-40 max-w-full' : 'w-16', column.align === 'right' && 'ml-auto')} />
                  </td>
                ))}
              </tr>
            ))}
          {rows?.map((row) => {
            const key = rowKey(row)
            const open = openRows.has(key)
            return (
              <Fragment key={key}>
                <tr className={cn('border-b', open && 'border-transparent')}>
                  {detail && (
                    <td className="align-top">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={open ? `${baseId}-${key}` : undefined}
                        aria-label={`Details of ${props.rowLabel?.(row) ?? 'this row'}`}
                        onClick={() => toggle(key)}
                        className="mt-1.5 grid size-8 place-items-center rounded-control text-muted hover:bg-sunken hover:text-ink focus-visible:-outline-offset-2 pointer-coarse:-ml-1 pointer-coarse:mt-0 pointer-coarse:size-11"
                      >
                        <ChevronRight aria-hidden className={cn('size-4 transition-transform', open && 'rotate-90')} />
                      </button>
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.id} className={cellClass(column)}>
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
                {detail && open && (
                  <tr id={`${baseId}-${key}`} className="border-b">
                    <td className="max-sm:hidden" />
                    <td colSpan={columns.length + 1} className="animate-fade-in pb-4 sm:pl-3">
                      {detail(row)}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
