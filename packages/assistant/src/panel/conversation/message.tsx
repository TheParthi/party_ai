import { lazy, memo, Suspense, useState } from 'react'
import { RotateCw, TriangleAlert } from 'lucide-react'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { useChat, type ChatMessage } from '../chat'
import { withoutMarks } from '../compose'
import { regenerate } from '../workspace'
import { AnswerForm } from './answer-form'
import { CodeChecks, CodeNext } from './code-notes'
import { CopyButton } from './copy-button'
import { ShownImages } from './pictures'

const Markdown = lazy(() => import('./markdown'))

/** Messages keep their identity while another one changes, so finished ones are not drawn again. */
export const Message = memo(function Message(props: { message: ChatMessage; last: boolean; idle: boolean; again: boolean; question?: ChatMessage }) {
  return props.message.author === 'USER' ? <Question message={props.message} /> : <Answer {...props} />
})

/** A question is the heading of its answer. */
function Question({ message }: { message: ChatMessage }) {
  const text = message.content
  const source = message.details?.source
  const error = message.details?.error_output
  return (
    <li className="space-y-2 border-t pt-4 first:border-0 first:pt-0">
      <span className="sr-only">You asked:</span>
      {message.images.length > 0 && <ShownImages images={message.images} />}
      <Folded className={cn('whitespace-pre-wrap', text.length < 200 && 'text-lg leading-snug font-semibold')} lines="line-clamp-[8]" long={text.length > 500}>
        {text}
      </Folded>
      {source && (
        <figure className="rounded-control bg-sunken px-3 py-2 text-sm text-muted">
          <blockquote>
            <Folded className={source.kind === 'CODE' ? 'font-mono text-xs whitespace-pre-wrap' : 'whitespace-pre-line'} lines="line-clamp-2" long={source.text.length > 90}>
              {source.kind === 'CODE' ? source.text : withoutMarks(source.text)}
            </Folded>
          </blockquote>
          {source.title && (
            <figcaption className="truncate pt-1 text-xs">
              {source.kind === 'PAGE' ? 'Page: ' : 'From '}
              <PageLink url={source.url}>{source.title}</PageLink>
            </figcaption>
          )}
        </figure>
      )}
      {error && (
        <figure className="rounded-control bg-sunken px-3 py-2 text-sm text-muted">
          <blockquote>
            <Folded className="font-mono text-xs whitespace-pre-wrap" lines="line-clamp-2" long={error.length > 90}>
              {error}
            </Folded>
          </blockquote>
          <figcaption className="pt-1 text-xs">Error message</figcaption>
        </figure>
      )}
    </li>
  )
}

function PageLink({ url, children }: { url: string; children: string }) {
  if (!/^https?:/.test(url)) return children
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  )
}

function Folded(props: { children: string; className: string; lines: string; long: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="text-sm">
      <p className={cn('wrap-anywhere', props.className, props.long && !open && props.lines)}>{props.children}</p>
      {props.long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="touch-link text-ink underline underline-offset-2">
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </div>
  )
}

function Waiting() {
  const { upload } = useChat()
  return upload === null ? 'Waiting for the answer' : `Sending, ${Math.floor(upload * 100)}%`
}

function Answer({ message, last, idle, again, question }: { message: ChatMessage; last: boolean; idle: boolean; again: boolean; question?: ChatMessage }) {
  const { content, status, modelName } = message
  const live = status === 'STREAMING'
  if (status === 'WAITING' || (live && !content)) {
    return (
      <li className="flex items-center gap-2 text-sm text-muted">
        <span aria-hidden className="writing" />
        <Waiting />
      </li>
    )
  }
  return (
    <li className="space-y-2">
      <span className="sr-only">Party answered:</span>
      <Suspense fallback={<div className="text-sm whitespace-pre-wrap wrap-anywhere">{content}</div>}>
        <Markdown text={content} live={live} />
      </Suspense>
      {!live && (
        <footer className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
          <div className="min-w-0 flex-1">
            {status === 'INCOMPLETE' && (
              <p className="flex items-center gap-1.5 text-ink">
                <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />
                Stopped before the end
              </p>
            )}
            {message.isCut && <p className="text-ink">The answer reached the longest length allowed here. Ask for the rest.</p>}
            <CodeChecks checks={message.checks} />
            {message.isShortened && <p className="text-ink">The text was too long, so only its first part was used.</p>}
            {modelName && <p className="truncate">{modelName}</p>}
          </div>
          <div className="-mr-1.5 flex">
            <CopyButton label="Copy the answer" text={() => content} />
            {last && again && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 focus-visible:-outline-offset-2"
                aria-label="Write the answer again"
                title="Write the answer again"
                disabled={!idle}
                onClick={() => void regenerate()}
              >
                <RotateCw aria-hidden />
              </Button>
            )}
          </div>
        </footer>
      )}
      {last && !live && again && question && <AnswerForm question={question} idle={idle} />}
      {last && !live && message.checks.length > 0 && <CodeNext message={message} idle={idle} />}
    </li>
  )
}
