import { useEffect } from 'react'
import { platform } from '@platform'
import { Button } from '@ui/button'
import { stopChoosing } from '../workspace'

/** While the user chooses an area. */
export function Choosing() {
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => event.key === 'Escape' && stopChoosing()
    document.addEventListener('keydown', cancel)
    return () => document.removeEventListener('keydown', cancel)
  }, [])
  return (
    <div role="status" className="flex items-center gap-2 rounded-control bg-sunken py-1 pr-1 pl-3 text-sm">
      <span className="min-w-0 flex-1 py-1">{platform.words.choosing}</span>
      <Button size="sm" onClick={stopChoosing}>
        Cancel
      </Button>
    </div>
  )
}
