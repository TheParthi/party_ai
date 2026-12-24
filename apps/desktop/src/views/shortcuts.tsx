import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@ui/button'
import { cn } from '@ui/lib/utils'
import { Switch } from '@ui/switch'
import { ViewPage } from '@/panel/header'
import { SettingRow } from '@/panel/views/setting-row'
import { Keys } from '@/shared/keys'
import { IN_WINDOW } from '~/keys'
import { native, onShortcuts, onTried, type Action, type Shortcut, type Shortcuts } from '~/native'
import { readPress } from '@/shared/press'
import { changeSettings, useSettings } from '~/settings'
import { SwitchRow } from './this-computer'

const LABELS: Record<Action, string> = {
  answer: 'Answer the selected question',
  explain: 'Explain the selected text',
  summarize: 'Summarize the selected text',
  rewrite: 'Rewrite the selected text',
  translate: 'Translate the selected text',
  solve: 'Write a program for the selected problem',
  debug: 'Find the problem in the selected code',
  capture: 'Capture the screen',
  area: 'Capture a part of the screen',
  analyse: 'Explain the captured picture',
  open: 'Type a question',
  hide: 'Hide or show QuickAssist',
  restore: 'Show QuickAssist',
  cancel: 'Stop the answer, while one is written',
  clear: 'New conversation',
  listen: 'Start or stop listening',
  pause: 'Pause or resume listening',
  send: 'Send the captured picture, or answer what was just said',
  result: 'Hide or show the answer',
  move_left: 'Move the bar left',
  move_right: 'Move the bar right',
  move_up: 'Move the bar up',
  move_down: 'Move the bar down',
  scroll_up: 'Scroll the answer up, while one is open',
  scroll_down: 'Scroll the answer down, while one is open',
  previous: 'Earlier answer, while one is open',
  next: 'Later answer, while one is open',
}

/** A message of the Rust part, with the name of the other action in it. */
function reasonOf(problem: unknown) {
  const text = String(problem)
  const other = text.match(/^duplicate:(\w+)$/)?.[1] as Action | undefined
  return other ? `“${LABELS[other]}” has these keys already.` : text
}

export default function ShortcutsView() {
  return (
    <ViewPage title="Shortcuts">
      <Everywhere />
      <section aria-label="In this window" className="mt-6 border-t pt-5">
        <h2 className="pb-1 text-lg font-semibold">In this window</h2>
        <dl className="text-sm">
          {IN_WINDOW.map(({ keys, label }) => (
            <SettingRow key={keys} label={label}>
              <Keys>{keys}</Keys>
            </SettingRow>
          ))}
          <SettingRow label="Send a question">
            <Keys>Enter</Keys>
          </SettingRow>
          <SettingRow label="New line in a question">
            <Keys>Shift+Enter</Keys>
          </SettingRow>
          <SettingRow label="Back to the conversation">
            <Keys>Esc</Keys>
          </SettingRow>
        </dl>
      </section>
    </ViewPage>
  )
}

export function Everywhere() {
  const { copySelection } = useSettings()
  const [shortcuts, setShortcuts] = useState<Shortcuts | null>(null)
  const [recording, setRecording] = useState<Action | null>(null)
  /** While trying: the actions whose keys have arrived. */
  const [tried, setTried] = useState<Action[] | null>(null)

  const change = useCallback((next: Promise<Shortcuts>) => {
    next.then(setShortcuts, (problem) => toast.error(reasonOf(problem)))
  }, [])
  useEffect(() => {
    change(native.shortcuts())
    const ends = [onShortcuts(setShortcuts), onTried((action) => setTried((before) => before && [...before, action]))]
    return () => {
      for (const end of ends) end()
      void native.shortcutsMode({ recording: false, trying: false })
    }
  }, [change])

  if (!shortcuts) return null
  const { on, actions } = shortcuts
  const record = (action: Action | null) => {
    setRecording(action)
    setTried(null)
    change(native.shortcutsMode({ recording: action !== null, trying: false }))
  }
  const tryThem = (trying: boolean) => {
    setTried(trying ? [] : null)
    change(native.shortcutsMode({ recording: false, trying }))
  }
  const isChanged = actions.some((row) => row.keys !== row.default || !row.enabled)

  return (
    <section aria-label="In every program" className="space-y-4">
      <h2 className="text-lg font-semibold">In every program</h2>
      <SwitchRow title="Use these shortcuts" checked={on} onChange={(next) => change(native.turnShortcuts(next))}>
        Windows gives these keys to QuickAssist, so other programs no longer get them. QuickAssist sees no other key you press.
      </SwitchRow>
      <ul className="text-sm">
        {actions.map((row) => (
          <Row
            key={row.action}
            row={row}
            on={on}
            isRecording={recording === row.action}
            isTried={tried?.includes(row.action) ?? false}
            onRecord={() => record(row.action)}
            onStop={() => record(null)}
            onSet={(keys, enabled) => {
              setRecording(null)
              native.setShortcut(row.action, keys, enabled).then(setShortcuts, (problem) => toast.error(reasonOf(problem))).finally(() => void native.shortcutsMode({ recording: false, trying: false }))
              setTried(null)
            }}
          />
        ))}
      </ul>
      {tried && (
        <p role="status" className="text-sm">
          Press your shortcuts now. They only show a tick here and do nothing else.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!on} onClick={() => tryThem(tried === null)}>
          {tried ? 'Stop trying' : 'Try the shortcuts'}
        </Button>
        <Button size="sm" disabled={!isChanged} onClick={() => change(native.resetShortcuts())}>
          Reset all keys
        </Button>
      </div>
      <SwitchRow title="Copy when there is no other way" checked={copySelection} onChange={(next) => void changeSettings({ copySelection: next })}>
        Some programs do not give out selected text. QuickAssist then presses Ctrl+C for you, reads the text, and puts back what was on your clipboard. This happens
        only when you press a shortcut.
      </SwitchRow>
    </section>
  )
}

type RowProps = {
  row: Shortcut
  on: boolean
  isRecording: boolean
  isTried: boolean
  onRecord: () => void
  onStop: () => void
  onSet: (keys: string | null, enabled: boolean) => void
}

function Row({ row, on, isRecording, isTried, onRecord, onStop, onSet }: RowProps) {
  const { action, keys, enabled, warning, problem } = row
  const label = LABELS[action]
  const button = useRef<HTMLButtonElement>(null)
  const [pressed, setPressed] = useState('')
  const [refused, setRefused] = useState<string | null>(null)

  async function press(event: KeyboardEvent) {
    if (!isRecording) return
    // Tab still leads out of the button.
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    const { keys: next, isComplete } = readPress(event.nativeEvent)
    setPressed(next)
    if (!isComplete) return
    if (next === 'Esc' && action !== 'cancel') return stop()
    if (next === 'Backspace') {
      setPressed('')
      return onSet(null, enabled)
    }
    try {
      await native.checkShortcut(action, next)
      setRefused(null)
      onSet(next, true)
    } catch (reason) {
      setRefused(reasonOf(reason))
    }
    setPressed('')
  }
  function stop() {
    setPressed('')
    setRefused(null)
    onStop()
  }

  const note = refused ?? (on && enabled ? problem : null)
  return (
    <li className="border-b py-2 last:border-0">
      <div className="flex min-h-9 items-center gap-3">
        <span id={`shortcut-${action}`} className={cn('min-w-0 flex-1', !enabled && 'text-muted')}>
          {label}
        </span>
        {isTried && (
          <span className="flex items-center gap-1 text-success">
            <CircleCheck aria-hidden className="size-4" />
            Works
          </span>
        )}
        <Button
          ref={button}
          size="sm"
          variant={isRecording ? 'secondary' : 'ghost'}
          aria-label={isRecording ? `Press the keys for: ${label}` : `Change the keys for: ${label}. Now ${keys ?? 'none'}`}
          title={isRecording ? 'Backspace removes the keys, Esc leaves them' : 'Change the keys'}
          className={cn('min-w-28 px-2', !isRecording && !enabled && 'text-muted')}
          onClick={() => (isRecording ? stop() : onRecord())}
          onKeyDown={(event) => void press(event)}
          onBlur={() => isRecording && stop()}
        >
          {isRecording ? pressed || 'Press the keys' : keys ? <Keys>{keys}</Keys> : 'Set keys'}
        </Button>
        <Switch aria-labelledby={`shortcut-${action}`} checked={enabled && keys !== null} disabled={!keys} onCheckedChange={(next) => onSet(keys, next)} />
      </div>
      {note ? (
        <p role="alert" className="flex items-start gap-1.5 pt-1 text-danger">
          <CircleAlert aria-hidden className="mt-0.75 size-4 shrink-0" />
          {note}
        </p>
      ) : (
        warning && (
          <p className="flex items-start gap-1.5 pt-1 text-xs text-muted">
            <Info aria-hidden className="size-4 shrink-0" />
            {warning}
          </p>
        )
      )}
    </li>
  )
}
