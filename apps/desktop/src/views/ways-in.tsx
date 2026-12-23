import { Way } from '@/panel/conversation/way'
import { useSettings } from '~/settings'

export function WaysIn() {
  const { shortcutsOn } = useSettings()
  return (
    <dl className="pt-2 text-sm">
      <Way name="Screen">Under Image, press Capture and choose any part of your screen.</Way>
      <Way name="Text">Copy it in any program, then press Paste under Text.</Way>
      <Way name="Shortcuts">
        {shortcutsOn ? 'Select text in any program and press your keys for it. The answer opens beside it.' : 'They ask about selected text in any program. Turn them on under Shortcuts.'}
      </Way>
      <Way name="Browser">Your conversations are the same as in the QuickAssist extension.</Way>
    </dl>
  )
}
