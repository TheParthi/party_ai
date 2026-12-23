import type { ClipboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ClipboardPaste, Ellipsis, FileText, TextSelect } from 'lucide-react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@ui/dropdown-menu'
import { useCurrentUser } from '@/api/session'
import { MAX_SELECTION_CHARS } from '@/shared/intents'
import { GROUPS, suggest, TEXT_ACTIONS, type Preset } from '@/shared/text-actions'
import { useChat } from '../chat'
import { aboutText, toAnswer, type Excerpt as Text } from '../compose'
import { Composer } from '../composer/composer'
import { Excerpt } from '../composer/excerpt'
import { maxContext } from '../query'
import { submit, update, useWorkspace } from '../workspace'
import type { ModeProps } from './registry'

/** Reads from the page or the program in front, and only when a button asks for it. */
async function take(what: 'selection' | 'page'): Promise<Text> {
  if (what === 'page' && platform.readPage) {
    const page = await platform.readPage(maxContext())
    if (!page.text) throw new Error('There is no text to read on this page.')
    return { ...page, kind: 'PAGE' }
  }
  const { kind, read } = platform.textSource
  const found = await read()
  if (!found.text) throw new Error(platform.words.noSelection)
  return { ...found, kind }
}

export default function TextMode({ limit }: ModeProps) {
  const { draft, excerpt } = useWorkspace()
  const taking = useMutation({
    mutationFn: take,
    onSuccess: (text) => update({ excerpt: text, notice: null, focusQuestion: true }),
    onError: (error) => update({ notice: error.message }),
  })

  /** The first thing pasted here is the text to work on, not the question. */
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData.getData('text/plain').trim()
    if (excerpt || draft.trim() || !text) return
    event.preventDefault()
    update({ excerpt: { kind: 'PASTED', text: text.slice(0, MAX_SELECTION_CHARS), title: '', url: '' } })
  }

  const taker = (what: 'selection' | 'page', label: string, Icon: typeof FileText) => (
    <Button
      size="sm"
      variant="ghost"
      className="px-1.5"
      pending={taking.isPending && taking.variables === what}
      disabled={taking.isPending}
      onClick={() => taking.mutate(what)}
    >
      {!(taking.isPending && taking.variables === what) && <Icon aria-hidden />}
      {label}
    </Button>
  )

  return (
    <Composer
      label={excerpt ? 'Your question about the text' : 'Text or question'}
      placeholder={excerpt ? 'Ask about this text' : 'Write or paste text here'}
      limit={limit}
      build={(text) => aboutText('ASK', excerpt, text)}
      onPaste={paste}
      above={
        <>
          {excerpt && (
            <Excerpt excerpt={excerpt} name="Text your question is about" onRemove={() => update({ excerpt: null, focusQuestion: true })} />
          )}
          <Actions />
        </>
      }
      tools={
        !excerpt && (
          <>
            {taker('selection', platform.textSource.label, platform.textSource.kind === 'PASTED' ? ClipboardPaste : TextSelect)}
            {platform.readPage && taker('page', 'This page', FileText)}
          </>
        )
      }
    />
  )
}

/** Works on the attached text, or on what was typed when nothing is attached. */
function Actions() {
  const { draft, excerpt } = useWorkspace()
  const { target_language: language } = useCurrentUser().preferences
  const { activity, messages } = useChat()
  const idle = activity === 'idle'
  const typed = draft.trim()
  const disabled = !idle || !(excerpt || typed)
  const run = (action: Preset) => void submit(aboutText(action, excerpt, excerpt ? '' : typed), { draft: excerpt ? draft : '', excerpt: null })
  const answer = () => void submit(toAnswer(excerpt, excerpt ? '' : typed), { draft: excerpt ? draft : '', excerpt: null })
  // Below an answer the room belongs to the answer.
  if (messages.length > 0 && !excerpt && !typed) return null
  const nearest = excerpt ? suggest(excerpt.text, excerpt.kind) : typed ? suggest(typed, 'PASTED') : suggest('', 'PASTED')

  return (
    <div role="group" aria-label="What to do with the text" className="flex gap-1.5">
      {/* A whole page is not a question. */}
      {excerpt?.kind !== 'PAGE' && (
        <Button size="sm" className="min-w-0 flex-auto px-1" disabled={disabled} onClick={answer} title="Finds out what kind of question the text is, and answers it">
          Answer
        </Button>
      )}
      {(excerpt?.kind === 'PAGE' ? nearest : nearest.slice(0, 2)).map((action) => (
        <Button key={action} size="sm" className="min-w-0 flex-auto px-1" disabled={disabled} onClick={() => run(action)}>
          {TEXT_ACTIONS[action].label}
        </Button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="px-2" disabled={disabled} aria-label="More actions" title="More actions">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto">
          {GROUPS.map(({ title, actions }, index) => (
            <div key={title} role="group" aria-label={title}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{title}</DropdownMenuLabel>
              {actions.map((action) => (
                <DropdownMenuItem key={action} onSelect={() => run(action)}>
                  {action === 'TRANSLATE' ? `Translate into ${language}` : TEXT_ACTIONS[action].label}
                </DropdownMenuItem>
              ))}
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
