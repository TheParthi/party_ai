import type { ClipboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { TextSelect } from 'lucide-react'
import { Button } from '@ui/button'
import type { SelectionAction } from '@/shared/intents'
import { MAX_SELECTION_CHARS } from '@/shared/messages'
import { activeTab, readSelection } from '@/shared/tabs'
import { useChat } from '../chat'
import { aboutSelection, question } from '../compose'
import { Composer } from '../composer/composer'
import { Excerpt } from '../composer/excerpt'
import { submit, update, useWorkspace } from '../workspace'
import type { ModeProps } from './registry'

const ACTIONS: { action: SelectionAction; label: string }[] = [
  { action: 'EXPLAIN', label: 'Explain' },
  { action: 'SUMMARIZE', label: 'Summarize' },
  { action: 'TRANSLATE', label: 'Translate' },
]

export default function TextMode({ limit }: ModeProps) {
  const { draft, excerpt } = useWorkspace()
  const idle = useChat().activity === 'idle'
  const take = useMutation({
    mutationFn: async () => readSelection(await activeTab()),
    onSuccess: (selection) =>
      update(
        selection.text
          ? { excerpt: selection, notice: null, focusQuestion: true }
          : { notice: 'No text is selected on the page. Select some, then try again.' },
      ),
    onError: (error) => update({ notice: error.message }),
  })

  /** The first thing pasted here is the text to work on, not the question. */
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData.getData('text/plain').trim()
    if (excerpt || draft.trim() || !text) return
    event.preventDefault()
    update({ excerpt: { text: text.slice(0, MAX_SELECTION_CHARS), title: '', url: '' } })
  }

  return (
    <Composer
      label={excerpt ? 'Your question about the text' : 'Text or question'}
      placeholder={excerpt ? 'Ask about this text' : 'Paste text here'}
      limit={limit}
      build={(text) => (excerpt ? aboutSelection('ASK', excerpt, text) : question(text))}
      onPaste={paste}
      above={
        excerpt && (
          <>
            <Excerpt excerpt={excerpt} onRemove={() => update({ excerpt: null, focusQuestion: true })} />
            <div className="grid grid-cols-3 gap-1.5">
              {ACTIONS.map(({ action, label }) => {
                const outgoing = aboutSelection(action, excerpt)
                return (
                  <Button
                    key={action}
                    size="sm"
                    className="px-1"
                    disabled={!idle || outgoing.content.length > limit}
                    onClick={() => void submit(outgoing, { draft, excerpt: null })}
                  >
                    {label}
                  </Button>
                )
              })}
            </div>
          </>
        )
      }
      tools={
        !excerpt && (
          <Button size="sm" variant="ghost" className="px-2" pending={take.isPending} onClick={() => take.mutate()}>
            {!take.isPending && <TextSelect aria-hidden />}
            Use the selected text
          </Button>
        )
      }
    />
  )
}
