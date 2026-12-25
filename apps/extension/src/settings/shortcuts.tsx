import { useState, type KeyboardEvent } from 'react'
import { CircleAlert, Info } from 'lucide-react'
import { Button } from '@ui/button'
import { Keys } from '@/shared/keys'
import { readPress } from '@/shared/press'
import { COMMANDS, type Command } from '~/shared/commands'
import { noteOnKeys, refuseKeys } from '~/shared/key-rules'
import { useKeys, useShortcuts } from '~/shared/shortcuts'
import { getLocal, setLocal } from '~/shared/storage'

export function Shortcuts() {
  const keys = useKeys()
  const chromeKeys = useShortcuts()
  const [recording, setRecording] = useState<Command | null>(null)
  if (!keys) return null
  const change = async (command: Command, next: string | null) => {
    setRecording(null)
    await setLocal({ keys: { ...(await getLocal()).keys, [command]: next } })
  }
  const isChanged = COMMANDS.some(({ command, keys: first }) => (keys[command] ?? null) !== first)
  const inChrome = (Object.keys(CHROME_LABELS) as (keyof typeof CHROME_LABELS)[]).filter((command) => chromeKeys[command])
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-2 text-muted">
        <p>To change a shortcut, click its keys (or Set keys), then press the new ones: Ctrl or Alt with another key, or a function key such as F8.</p>
        <p>They work in this panel and on every site where answers under selected text are on. There the page and Chrome leave these keys to Party.</p>
      </div>
      <ul>
        {COMMANDS.map(({ command, label }) => (
          <Row
            key={command}
            label={label}
            keys={keys[command]}
            isRecording={recording === command}
            onRecord={() => setRecording(command)}
            onStop={() => setRecording(null)}
            onSet={(next) => void change(command, next)}
            refuse={(next) => refuseKeys(command, next, keys, chromeKeys)}
            note={noteOnKeys(command, keys[command])}
          />
        ))}
      </ul>
      <Button size="sm" disabled={!isChanged} onClick={() => void setLocal({ keys: {} })}>
        Reset all keys
      </Button>
      <div className="space-y-2 border-t pt-3 text-muted">
        <p>
          Chrome also keeps shortcuts of its own for Party. They work on sites where answers under selected text are off too
          {inChrome.length ? ': ' : '. None are set.'}
          {inChrome.map((command, index) => (
            <span key={command}>
              {index > 0 && ', '}
              <Keys>{chromeKeys[command]!}</Keys> {CHROME_LABELS[command]}
            </span>
          ))}
          {inChrome.length > 0 && '.'}
        </p>
        <Button size="sm" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
          Open Chrome's shortcut settings
        </Button>
      </div>
    </div>
  )
}
/** What each command does, for the list of Chrome's own keys. Chrome can give keys to every command in the manifest. */
const CHROME_LABELS = {
  'open-assistant': 'opens the panel',
  'capture-region': 'captures part of the page',
  'capture-page': 'answers the whole page as a picture',
  'ask-selection': 'asks about the selected text',
  'open-coding': 'opens the Code tab',
  'answer-selection': 'answers the selected question',
  'explain-selection': 'explains the selected text',
  'summarize-selection': 'summarizes the selected text',
  'rewrite-selection': 'rewrites the selected text',
  'translate-selection': 'translates the selected text',
  'generate-code': 'writes a program for the selected problem',
  'debug-code': 'finds the problem in the selected code',
  'analyse-image': 'explains the captured picture',
  'toggle-panel': 'hides or shows the panel',
  'stop-answer': 'stops the answer',
  'clear-conversation': 'starts a new conversation',
}

type RowProps = {
  label: string
  keys: string | undefined
  isRecording: boolean
  onRecord: () => void
  onStop: () => void
  onSet: (keys: string | null) => void
  refuse: (keys: string) => string | null
  /** What the keys do elsewhere. */
  note: string | null
}

function Row({ label, keys, isRecording, onRecord, onStop, onSet, refuse, note }: RowProps) {
  const [pressed, setPressed] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const stop = () => {
    setPressed('')
    setProblem(null)
    onStop()
  }
  function press(event: KeyboardEvent) {
    // Tab still leads out of the button.
    if (!isRecording || (event.key === 'Tab' && !event.ctrlKey && !event.altKey)) return
    event.preventDefault()
    event.stopPropagation()
    const { keys: next, isComplete } = readPress(event.nativeEvent)
    setPressed(isComplete ? '' : next)
    if (!isComplete) return
    if (next === 'Esc') return stop()
    const refused = next === 'Backspace' ? null : refuse(next)
    setProblem(refused)
    if (!refused) onSet(next === 'Backspace' ? null : next)
  }
  return (
    <li className="border-b py-1 last:border-0">
      <div className="flex min-h-9 items-center gap-3">
        <span className="min-w-0 flex-1">{label}</span>
        <Button
          size="sm"
          variant={isRecording ? 'secondary' : 'ghost'}
          className="min-w-28 px-2"
          aria-label={isRecording ? `Press the keys for: ${label}` : `Change the keys for: ${label}. Now ${keys ?? 'none'}`}
          title={isRecording ? 'Backspace removes the keys. Esc keeps the old ones.' : 'Change the keys'}
          onClick={isRecording ? stop : onRecord}
          onKeyDown={press}
          onBlur={() => isRecording && stop()}
        >
          {isRecording ? pressed || 'Press the new keys' : keys ? <Keys>{keys}</Keys> : 'Set keys'}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="flex items-start gap-1.5 pb-1 text-danger">
          <CircleAlert aria-hidden className="mt-0.75 size-4 shrink-0" />
          {problem}
        </p>
      ) : (
        note && (
          <p className="flex items-start gap-1.5 pb-1 text-xs text-muted">
            <Info aria-hidden className="size-4 shrink-0" />
            {note}
          </p>
        )
      )}
    </li>
  )
}
