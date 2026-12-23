import { Way } from '@/panel/conversation/way'
import { Keys } from '@/shared/keys'
import { useKeys } from '~/shared/shortcuts'

export function WaysIn() {
  const keys = useKeys()
  const answer = keys?.['answer-selection']
  const panel = keys?.['toggle-panel']
  return (
    <dl className="pt-2 text-sm">
      <Way name="Selected text">Select it and press your shortcut, or right-click it.</Way>
      <Way name="Toolbar">Click the QuickAssist icon on any page.</Way>
      <Way name="Keyboard">
        {answer || panel ? (
          <>
            {answer && (
              <span className="block">
                <Keys>{answer}</Keys> answers selected text
              </span>
            )}
            {panel && (
              <span className="block pt-1">
                <Keys>{panel}</Keys> shows or hides this panel
              </span>
            )}
          </>
        ) : (
          'No shortcuts are set. You can choose them in Settings.'
        )}
      </Way>
    </dl>
  )
}
