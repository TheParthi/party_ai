import { TriangleAlert } from 'lucide-react'
import type { Schema } from '@quickassist/shared-types'
import { Button } from '@ui/button'
import { CODE_ACTIONS, mainCode, type CodePreset } from '@/shared/code-actions'
import type { ChatMessage } from '../chat'
import { aboutCode } from '../compose'
import { submit, update } from '../workspace'

/** What is known about the code of an answer. It was never run, and this always says so. */
export function CodeChecks({ checks }: { checks: Schema<'CodeCheck'>[] }) {
  if (!checks.length) return null
  const wrong = checks.find(({ status }) => status === 'SYNTAX_ERROR')
  const incomplete = checks.find(({ is_incomplete }) => is_incomplete)
  const allRead = checks.every(({ status }) => status === 'SYNTAX_OK')
  const place = ({ line }: Schema<'CodeCheck'>) => (line ? ` near line ${line}` : '')
  return (
    <div>
      {(wrong ?? incomplete) && (
        <p className="flex items-start gap-1.5 text-ink">
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />
          {wrong ? `The code may have a syntax error${place(wrong)}.` : `Part of the code is missing${place(incomplete!)}.`}
        </p>
      )}
      <p>{allRead ? 'Syntax checked. Not compiled or run.' : 'Not compiled or run.'}</p>
    </div>
  )
}

const NEXT: CodePreset[] = ['EXPLAIN', 'OPTIMIZE', 'REVIEW', 'TEST_CASES']

/** The next step with the program of the latest answer. */
export function CodeNext({ message, idle }: { message: ChatMessage; idle: boolean }) {
  const text = mainCode(message.content)
  if (!text) return null
  const code = { kind: 'CODE', text, title: '', url: '' } as const
  return (
    <div role="group" aria-label="With this code" className="flex flex-wrap gap-1.5">
      {NEXT.map((action) => (
        <Button key={action} size="sm" className="px-2.5" disabled={!idle} onClick={() => void submit(aboutCode(action, { code, errorText: '', text: '' }), {})}>
          {CODE_ACTIONS[action].label}
        </Button>
      ))}
      <Button
        size="sm"
        className="px-2.5"
        disabled={!idle}
        title="Attach this code, then paste the error message"
        onClick={() => update({ mode: 'code', code, focusQuestion: true })}
      >
        Fix an error
      </Button>
    </div>
  )
}
