import { Button } from '@ui/button'
import { SettingRow } from '@/panel/views/setting-row'
import { Keys } from '@/shared/keys'
import { useShortcuts, type Command } from '~/shared/shortcuts'

const COMMANDS: { command: Command; label: string }[] = [
  { command: 'open-assistant', label: 'Open the assistant' },
  { command: 'ask-selection', label: 'Ask about the selected text' },
  { command: 'capture-region', label: 'Capture part of the page' },
  { command: 'open-coding', label: 'Open Code' },
  { command: 'answer-selection', label: 'Answer the selected question' },
  { command: 'explain-selection', label: 'Explain the selected text' },
  { command: 'summarize-selection', label: 'Summarize the selected text' },
  { command: 'rewrite-selection', label: 'Rewrite the selected text' },
  { command: 'translate-selection', label: 'Translate the selected text' },
  { command: 'generate-code', label: 'Write a program for the selected problem' },
  { command: 'debug-code', label: 'Find the problem in the selected code' },
  { command: 'analyse-image', label: 'Explain the captured picture' },
  { command: 'toggle-panel', label: 'Show or hide this panel' },
  { command: 'stop-answer', label: 'Stop the answer' },
  { command: 'clear-conversation', label: 'New conversation' },
]

export function Shortcuts() {
  const keys = useShortcuts()
  const missing = COMMANDS.some(({ command }) => keys[command] === '')
  return (
    <>
      <dl className="text-sm">
        {COMMANDS.map(({ command, label }) => (
          <SettingRow key={command} label={label}>
            {keys[command] ? <Keys>{keys[command]}</Keys> : keys[command] === '' ? 'Not set' : null}
          </SettingRow>
        ))}
        <SettingRow label="New line in a question">
          <Keys>Shift+Enter</Keys>
        </SettingRow>
      </dl>
      {missing && (
        <p className="text-sm text-muted">Chrome sets up to four of these by itself, unless another extension already uses the keys. Choose keys for the others in Chrome.</p>
      )}
      <Button size="sm" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
        Open Chrome's shortcut settings
      </Button>
    </>
  )
}
