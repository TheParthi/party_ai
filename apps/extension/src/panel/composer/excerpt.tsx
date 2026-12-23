import { X } from 'lucide-react'
import { Button } from '@ui/button'
import { countOf } from '@ui/lib/format'
import { Highlight } from '@/shared/highlight'
import type { SelectedText } from '@/shared/intents'

/** Text from the page that will be sent with the next question. */
export function Excerpt({ excerpt, onRemove }: { excerpt: SelectedText; onRemove: () => void }) {
  return (
    <figure className="flex items-start gap-1" aria-label="Text your question is about">
      <div className="min-w-0 flex-1 space-y-1">
        <blockquote>
          <Highlight text={excerpt.text} />
        </blockquote>
        <figcaption className="flex gap-3 text-xs text-muted">
          <span className="truncate">{excerpt.title ? `From ${excerpt.title}` : 'Pasted text'}</span>
          <span className="shrink-0">{countOf(excerpt.text.length, 'character')}</span>
        </figcaption>
      </div>
      <Button size="icon" variant="ghost" className="-mt-1 -mr-1 size-8" aria-label="Remove the text" title="Remove the text" onClick={onRemove}>
        <X aria-hidden />
      </Button>
    </figure>
  )
}
