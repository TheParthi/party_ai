import { ViewPage } from '@/panel/header'
import { SettingRow } from '@/panel/views/setting-row'
import { Keys } from '@/shared/keys'
import { IN_WINDOW } from '~/keys'

export default function ShortcutsView() {
  return (
    <ViewPage title="Shortcuts">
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
    </ViewPage>
  )
}
