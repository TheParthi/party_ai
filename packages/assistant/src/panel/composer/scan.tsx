import { X } from 'lucide-react'
import { Button } from '@ui/button'
import { Textarea } from '@ui/textarea'
import { PictureButton } from '../conversation/pictures'
import { dropScan, readPicture, stopReading, type Scan as State } from '../scan'
import { update } from '../workspace'

/** A picture on its way to becoming text: look at it, have it read, correct what was read. */
export function Scan({ scan }: { scan: State }) {
  const { image, status, text, problem } = scan
  const small = status !== 'waiting'
  return (
    <section aria-label="Text from a picture" className="space-y-2">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <PictureButton image={image} src={image.dataUrl} className={small ? 'max-h-12 w-20' : 'max-h-[22dvh] w-full'} />
        </div>
        <Button size="icon" variant="ghost" className="size-8" aria-label="Remove the picture" title="Remove the picture" onClick={dropScan}>
          <X aria-hidden />
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-sm">
          {problem}
        </p>
      )}
      {status === 'waiting' && (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" className="flex-auto" onClick={() => void readPicture('EXTRACT_TEXT')}>
            Read the text
          </Button>
          <Button size="sm" className="flex-auto" onClick={() => void readPicture('DIAGRAM')}>
            Describe the diagram
          </Button>
        </div>
      )}
      {status === 'reading' && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden className="writing" />
          <span className="flex-1">Reading the picture</span>
          <Button size="sm" onClick={stopReading}>
            Stop
          </Button>
        </div>
      )}
      {status === 'review' && (
        <>
          <label htmlFor="scan-text" className="block text-sm font-medium">
            Check what was read
          </label>
          <Textarea
            id="scan-text"
            rows={4}
            spellCheck={false}
            value={text}
            onChange={(event) => update({ scan: { ...scan, text: event.target.value } })}
            className="max-h-[30dvh] font-mono text-xs"
          />
          <Button
            size="sm"
            variant="primary"
            className="w-full"
            disabled={!text.trim()}
            onClick={() => update({ scan: null, code: { kind: 'PASTED', text: text.trim(), title: '', url: '' }, focusQuestion: true })}
          >
            Use this text
          </Button>
        </>
      )}
    </section>
  )
}
