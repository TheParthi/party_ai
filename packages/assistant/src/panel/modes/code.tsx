import { useRef, type ClipboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ClipboardPaste, Crop, Ellipsis, ImagePlus, TextSelect } from 'lucide-react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@ui/dropdown-menu'
import { Select } from '@ui/select'
import { useCurrentUser } from '@/api/session'
import { CODE_ACTIONS, CODE_GROUPS, suggestForCode, type CodePreset } from '@/shared/code-actions'
import { MAX_SELECTION_CHARS } from '@/shared/intents'
import { looksLikeCode, looksLikeError } from '@/shared/text-actions'
import { useChat } from '../chat'
import { aboutCode } from '../compose'
import { Choosing } from '../composer/choosing'
import { Composer } from '../composer/composer'
import { Excerpt } from '../composer/excerpt'
import { Scan } from '../composer/scan'
import { ACCEPTED } from '../images'
import { usePreference } from '../preference'
import { useConfig } from '../query'
import { choosePart, scanFile, submit, update, useWorkspace } from '../workspace'
import type { ModeProps } from './registry'

/** What the server accepts. */
const MAX_ERROR_CHARS = 20_000

export default function CodeMode({ limit }: ModeProps) {
  const { draft, code, errorText, scan, choosing } = useWorkspace()

  /** The first thing pasted is the problem or the code. An error message pasted after that goes with it. */
  function paste(event: ClipboardEvent) {
    const [file] = event.clipboardData.files
    if (file) {
      event.preventDefault()
      return void scanFile(file)
    }
    const text = event.clipboardData.getData('text/plain').trim().slice(0, MAX_SELECTION_CHARS)
    if (!text || draft.trim()) return
    if (!code) update({ code: { kind: 'PASTED', text, title: '', url: '' } })
    else if (!errorText && looksLikeError(text)) update({ errorText: text.slice(0, MAX_ERROR_CHARS) })
    else return
    event.preventDefault()
  }

  return (
    <Composer
      label={code ? 'Your question about the code' : 'Problem, code or question'}
      placeholder={scan ? 'First turn the picture into text' : errorText ? 'Say what should happen, or ask' : code ? 'Ask, or paste the error message' : 'Paste a problem or code, or ask a question'}
      limit={limit}
      attached={scan ? false : undefined}
      build={(text) => aboutCode('ASK', { code, errorText, text })}
      onPaste={paste}
      above={
        <>
          <Choices />
          {choosing !== null && <Choosing />}
          {scan && <Scan scan={scan} />}
          {code && <Excerpt excerpt={code} name="Text your question is about" onRemove={() => update({ code: null, focusQuestion: true })} />}
          {errorText && (
            <Excerpt
              excerpt={{ kind: 'PASTED', text: errorText, title: '', url: '' }}
              name="Error message"
              onRemove={() => update({ errorText: '', focusQuestion: true })}
            />
          )}
          {!scan && <Actions />}
        </>
      }
      tools={!code && !scan && <Sources />}
    />
  )
}

const LEVELS = [
  { value: 'BEGINNER', label: 'For beginners', description: 'Every term explained, with small examples' },
  { value: 'ADVANCED', label: 'For experts', description: 'Design, guarantees and trade-offs' },
] as const

/** Both are remembered with the account. */
function Choices() {
  const { code, errorText } = useWorkspace()
  // Code that is there already has its language.
  const asksForLanguage = !errorText && !looksLikeCode(code?.text ?? '')
  const { programming_language, code_level } = useCurrentUser().preferences
  const languages = useConfig().data?.coding_languages ?? []
  const change = usePreference()
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1.5">
      {asksForLanguage && (
        <Select
          aria-label="Programming language"
          className="h-8 pointer-coarse:h-11"
          value={languages.find((name) => name === programming_language) ?? languages[0] ?? ''}
          onValueChange={(name) => change.mutate({ programming_language: name || null })}
          options={languages.map((name) => ({ value: name, label: name }))}
        />
      )}
      <Select
        aria-label="Explained for"
        className="h-8 pointer-coarse:h-11"
        value={code_level ?? ''}
        onValueChange={(level) => change.mutate({ code_level: level || null })}
        options={LEVELS}
        emptyLabel="Any level"
      />
    </div>
  )
}

function Sources() {
  const SourceIcon = platform.textSource.kind === 'PASTED' ? ClipboardPaste : TextSelect
  const { choosing } = useWorkspace()
  const canSee = useConfig().data?.ready.includes('IMAGE')
  const file = useRef<HTMLInputElement>(null)
  const taking = useMutation({
    mutationFn: async () => {
      const { kind, read } = platform.textSource
      const found = await read()
      if (!found.text) throw new Error(platform.words.noSelection)
      return { ...found, kind }
    },
    onSuccess: (code) => update({ code, notice: null, focusQuestion: true }),
    onError: (error) => update({ notice: error.message }),
  })
  return (
    <>
      <Button size="sm" variant="ghost" className="px-1.5" pending={taking.isPending} onClick={() => taking.mutate()}>
        {!taking.isPending && <SourceIcon aria-hidden />}
        {platform.textSource.label}
      </Button>
      {canSee && (
        <>
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            aria-label="Capture"
            title={platform.words.captureTitle}
            disabled={choosing !== null}
            onClick={() => void choosePart(null, 'code')}
          >
            <Crop aria-hidden />
          </Button>
          <Button size="icon" variant="ghost" className="size-8" aria-label="Picture file" title="Choose a picture of code or a problem" onClick={() => file.current?.click()}>
            <ImagePlus aria-hidden />
          </Button>
          <input
            ref={file}
            type="file"
            accept={ACCEPTED}
            hidden
            aria-label="Picture of code"
            onChange={(event) => {
              const [chosen] = event.target.files ?? []
              if (chosen) void scanFile(chosen)
              event.target.value = ''
            }}
          />
        </>
      )}
    </>
  )
}

/** Works on the attached text, or on what was typed when nothing is attached. */
function Actions() {
  const { draft, code, errorText } = useWorkspace()
  const { activity, messages } = useChat()
  const idle = activity === 'idle'
  const typed = draft.trim()
  const material = code?.text ?? typed
  const disabled = !idle || !(material || errorText)
  // Below an answer the room belongs to the answer.
  if (messages.length > 0 && !material && !errorText) return null
  const run = (action: CodePreset) => void submit(aboutCode(action, { code, errorText, text: typed }))
  return (
    <div role="group" aria-label="What to do with the problem or code" className="flex gap-1.5">
      {suggestForCode(material, errorText !== '').map((action) => (
        <Button key={action} size="sm" className="min-w-0 flex-auto px-1" disabled={disabled} onClick={() => run(action)}>
          {CODE_ACTIONS[action].label}
        </Button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="px-2" disabled={disabled} aria-label="More actions" title="More actions">
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto">
          {CODE_GROUPS.map(({ title, actions }, index) => (
            <div key={title} role="group" aria-label={title}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel>{title}</DropdownMenuLabel>
              {actions.map((action) => (
                <DropdownMenuItem key={action} onSelect={() => run(action)}>
                  {CODE_ACTIONS[action].label}
                </DropdownMenuItem>
              ))}
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
