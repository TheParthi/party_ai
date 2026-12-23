import { Button } from '@ui/button'
import { SettingRow } from '@/panel/views/setting-row'
import { Keys } from '@/shared/keys'
import { useShortcuts, type Command } from '~/shared/shortcuts'

const COMMANDS: { command: Command; label: string }[] = [
  { command: 'open-assistant', label: 'Open the assistant' },
  { command: 'ask-selection', label: 'Ask about the selected text' },
  { command: 'capture-region', label: 'Capture part of the page' },
  { command: 'open-coding', label: 'Open Code' },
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
        <p className="text-sm text-muted">A shortcut stays unset when another extension already uses its keys. Choose others in Chrome.</p>
      )}
      <Button size="sm" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>
        Open Chrome's shortcut settings
      </Button>
    </>
  )
}
