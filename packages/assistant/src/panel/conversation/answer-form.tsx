import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@ui/dropdown-menu'
import { KIND_GROUPS, KINDS, type QuestionKind } from '@/shared/kinds'
import { LENGTHS } from '@/shared/preferences'
import type { ChatMessage } from '../chat'
import { useConfig } from '../query'
import { regenerate } from '../workspace'

/** What the latest question was taken for, and a way to have it answered as something else. */
export function AnswerForm({ question, idle }: { question: ChatMessage; idle: boolean }) {
  const languages = useConfig().data?.coding_languages ?? []
  const { details, images } = question
  if (!details || images.length > 0) return null
  const { kind, language, response_style: length } = details
  return (
    <div role="group" aria-label="Answer it another way" className="-ml-1.5 flex flex-wrap gap-1.5">
      <Choice name={kind ? 'Answered as' : 'Answer it in another'} shown={kind ? KINDS[kind].label : 'Format'} idle={idle}>
        <DropdownMenuRadioGroup value={kind ?? ''} onValueChange={(chosen) => void regenerate({ kind: chosen as QuestionKind })}>
          {KIND_GROUPS.map(({ title, kinds }) => (
            <div key={title} role="group" aria-label={title}>
              <DropdownMenuLabel>{title}</DropdownMenuLabel>
              {kinds.map((each) => (
                <DropdownMenuRadioItem key={each} value={each}>
                  {KINDS[each].label}
                </DropdownMenuRadioItem>
              ))}
            </div>
          ))}
        </DropdownMenuRadioGroup>
      </Choice>
      {/* Every other kind has a length of its own. */}
      {details.action !== 'ANSWER' && !details.code_only && (
        <Choice name="Length" shown={LENGTHS.find(({ value }) => value === length)!.label} idle={idle}>
          <DropdownMenuRadioGroup value={length} onValueChange={(chosen) => void regenerate({ response_style: chosen as typeof length })}>
            {LENGTHS.map(({ value, label }) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </Choice>
      )}
      {details.action === 'SOLVE' && language && (
        <Choice name="Programming language" shown={language} idle={idle}>
          <DropdownMenuRadioGroup value={language} onValueChange={(chosen) => void regenerate({ language: chosen })}>
            {languages.map((name) => (
              <DropdownMenuRadioItem key={name} value={name}>
                {name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </Choice>
      )}
    </div>
  )
}

export function Choice({ name, shown, idle, children }: { name: string; shown: string; idle: boolean; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="gap-1 px-1.5 text-muted focus-visible:-outline-offset-2" disabled={!idle} aria-label={`${name}: ${shown}`} title={name}>
          {shown}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-y-auto">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
