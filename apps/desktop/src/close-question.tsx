import { useEffect, useState } from 'react'
import { Button } from '@ui/button'
import { Dialog, DialogFooter } from '@ui/dialog'
import { native, onCloseRequest } from './native'

/** Asked the first time the window is closed. The answer is remembered, and can be changed in Settings. */
export function CloseQuestion() {
  const [open, setOpen] = useState(false)
  useEffect(() => onCloseRequest(() => setOpen(true)), [])
  function answer(keepRunning: boolean) {
    setOpen(false)
    void native.closeMain(keepRunning)
  }
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Keep QuickAssist running?">
      <p className="text-sm text-muted">
        It can wait as an icon beside the clock, and opens again when you click it. It does nothing until you ask. You can change this in Settings.
      </p>
      <DialogFooter>
        <Button variant="primary" onClick={() => answer(true)}>
          Keep it running
        </Button>
        <Button onClick={() => answer(false)}>Quit</Button>
      </DialogFooter>
    </Dialog>
  )
}
