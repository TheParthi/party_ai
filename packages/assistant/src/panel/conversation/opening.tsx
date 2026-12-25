import { platform } from '@platform'
import { modeOf } from '../modes/registry'
import { useWorkspace } from '../workspace'

/** An empty conversation: one question, and for Ask the ways to get here from a page. */
export function Opening() {
  const mode = modeOf(useWorkspace().mode)
  return (
    <div className="scroll-column h-full">
      <div className="scroll-content flex min-h-full flex-col gap-3 py-4">
        {platform.Invite && <platform.Invite />}
        <h2 className="mt-auto text-poster">{mode.opening}</h2>
        <p className="max-w-prose text-sm text-muted">{mode.about}</p>
        {mode.id === 'ask' && <platform.WaysIn />}
      </div>
    </div>
  )
}
