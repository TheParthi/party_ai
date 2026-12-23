import type { ReactNode } from 'react'
import { Keys, useShortcuts } from '@/shared/shortcuts'
import { modeOf } from '../modes/registry'
import { useWorkspace } from '../workspace'

/** An empty conversation: one question, and for Ask the ways to get here from a page. */
export function Opening() {
  const mode = modeOf(useWorkspace().mode)
  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto px-4 py-4">
      <h2 className="mt-auto text-poster">{mode.opening}</h2>
      <p className="max-w-prose text-sm text-muted">{mode.about}</p>
      {mode.id === 'ask' && <WaysIn />}
    </div>
  )
}

function WaysIn() {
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

function Way({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 border-t py-2">
      <dt className="font-medium">{name}</dt>
      <dd className="text-pretty text-muted">{children}</dd>
    </div>
  )
}
