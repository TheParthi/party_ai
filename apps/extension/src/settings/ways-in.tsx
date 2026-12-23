import { Way } from '@/panel/conversation/way'
import { Keys } from '@/shared/keys'
import { useShortcuts } from '~/shared/shortcuts'

export function WaysIn() {
  const keys = useShortcuts()
  const open = keys['open-assistant']
  const ask = keys['ask-selection']
  return (
    <dl className="pt-2 text-sm">
      <Way name="Toolbar">Click the QuickAssist icon on any page.</Way>
      <Way name="Selected text">Right-click it and choose what to do.</Way>
      <Way name="Keyboard">
        {open || ask ? (
          <>
            {open && (
              <span className="block">
                <Keys>{open}</Keys> opens this panel
              </span>
            )}
            {ask && (
              <span className="block pt-1">
                <Keys>{ask}</Keys> asks about selected text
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
