import { Select } from '@ui/select'
import { useCurrentUser } from '@/api/session'
import { usePreference } from '@/panel/preference'
import { CODE_ORDERS, CODE_STYLES, LENGTHS, LEVELS } from '@/shared/preferences'
import { changeSettings, useSettings } from '~/settings'
import { PlaceOfBar, StartWithWindows, SwitchRow } from '~/views/this-computer'
import { Named } from './settings-tab'

export function MoreSettings() {
  const { response_style, code_level, code_order, code_style, detect_programming_language } = useCurrentUser().preferences
  const { mutate } = usePreference()
  const { startMinimized, answerCaptures } = useSettings()
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-4">
        <Named name="Length">{(id) => <Select id={id} value={response_style} onValueChange={(style) => style && mutate({ response_style: style })} options={LENGTHS} />}</Named>
        <Named name="Explained">
          {(id) => <Select id={id} value={code_level ?? ''} onValueChange={(level) => mutate({ code_level: level || null })} options={LEVELS} emptyLabel="For any level" />}
        </Named>
        <Named name="Order">
          {(id) => <Select id={id} value={code_order ?? ''} onValueChange={(order) => mutate({ code_order: order || null })} options={CODE_ORDERS} emptyLabel="What suits it" />}
        </Named>
        <Named name="Style of code">
          {(id) => <Select id={id} value={code_style ?? ''} onValueChange={(style) => mutate({ code_style: style || null })} options={CODE_STYLES} emptyLabel="Usual style" />}
        </Named>
      </div>
      <SwitchRow title="Answer captures at once" checked={answerCaptures} onChange={(on) => void changeSettings({ answerCaptures: on })}>
        A picture is sent as soon as it is taken. Turn it off to look at the picture first, or to send several together.
      </SwitchRow>
      <SwitchRow title="Use the problem's programming language" checked={detect_programming_language} onChange={(on) => mutate({ detect_programming_language: on })}>
        When a problem names a programming language, the answer uses that one.
      </SwitchRow>
      <StartWithWindows />
      <SwitchRow title="Start without the bar" checked={startMinimized} onChange={(on) => void changeSettings({ startMinimized: on })}>
        Only the icon beside the clock appears. Your shortcut or a click on it shows the bar.
      </SwitchRow>
      <PlaceOfBar />
    </div>
  )
}
