import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@ui/button'
import { countOf, formatNumber } from '@ui/lib/format'
import { Highlight } from '@/shared/highlight'
import { looksLikeCode, looksLikeError } from '@/shared/text-actions'
import { withoutMarks, type Excerpt as Text } from '../compose'
import { maxContext } from '../query'

const WHERE = { SELECTION: 'From', PAGE: 'Page:', PASTED: 'Pasted text', CODE: 'Code', TRANSCRIPT: 'Meeting' } as const

/** Text that will be sent with the next question. Everything that leaves the browser can be read here first. */
export function Excerpt({ excerpt, name, onRemove }: { excerpt: Text; name: string; onRemove: () => void }) {
  const [open, setOpen] = useState(false)
  const { kind, text, title, url, surrounding } = excerpt
  const total = Math.max(excerpt.total ?? 0, text.length)
  const used = Math.min(text.length, maxContext())
  const label = title ? `${WHERE[kind]} ${title}` : name === 'Error message' ? name : WHERE[kind]
  return (
    <figure className="flex items-start gap-1" aria-label={name}>
      <div className="min-w-0 flex-1 space-y-1">
        {open ? (
          <div
            tabIndex={0}
            role="region"
            aria-label="Everything that will be sent"
            className="max-h-[30dvh] space-y-2 overflow-y-auto rounded-control bg-sunken px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere"
          >
            {url && <p className="text-muted">{`${title}\n${url}`}</p>}
            <p>{text.slice(0, used)}</p>
            {surrounding && (
              <>
                <p className="text-muted">Around it, for context:</p>
                <p>{surrounding}</p>
              </>
            )}
          </div>
        ) : (
          <blockquote>
            {looksLikeCode(text) || looksLikeError(text) ? (
              // Code means nothing without its lines.
              <pre className="overflow-hidden rounded-control bg-sunken px-3 py-1.5 font-mono text-xs whitespace-pre">{text.slice(0, 1000).split('\n').slice(0, 3).join('\n')}</pre>
            ) : (
              <Highlight text={withoutMarks(text)} />
            )}
          </blockquote>
        )}
        <figcaption className="space-y-0.5 text-xs text-muted">
          {title && <p className="truncate">{label}</p>}
          {total > used && (
            <p className="text-ink">
              {`This is too long. Only the first ${formatNumber(used)} of ${countOf(total, 'character')} will be sent.`}
            </p>
          )}
          <p className="flex flex-wrap gap-x-3">
            <span>{title ? countOf(used, 'character') : `${label}, ${countOf(used, 'character')}`}</span>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="touch-link text-ink underline underline-offset-2">
              {open ? 'Show less' : 'Show all'}
            </button>
          </p>
        </figcaption>
      </div>
      <Button size="icon" variant="ghost" className="-mt-1 -mr-1 size-8" aria-label={name === 'Error message' ? 'Remove the error message' : 'Remove the text'} title="Remove" onClick={onRemove}>
        <X aria-hidden />
      </Button>
    </figure>
  )
}
