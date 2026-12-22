import { useState, type ReactNode } from 'react'
import { AlertDialog } from 'radix-ui'
import { useReturnFocus } from '@/lib/use-return-focus'
import { cn } from '@/lib/utils'
import { Button } from './button'
import { layerClasses, overlayClasses } from './dialog'
import { FormError } from './field'

type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A question that names the thing, such as "Deactivate Asha Rao?" */
  title: string
  /** What will happen, including what cannot be undone. */
  description: ReactNode
  /** The same verb as the button that opened the dialog. */
  confirmLabel: string
  tone?: 'danger' | 'default'
  /** The dialog stays open while this runs, closes when it succeeds and shows the message when it fails. */
  onConfirm: () => Promise<unknown>
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const { open, onOpenChange, title, description, confirmLabel, tone = 'danger', onConfirm } = props
  const returnFocus = useReturnFocus()
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string>()

  function change(next: boolean) {
    if (pending) return
    setProblem(undefined)
    onOpenChange(next)
  }

  async function confirm() {
    setPending(true)
    setProblem(undefined)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'This did not work. Try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={change}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlayClasses} />
        <AlertDialog.Content {...returnFocus} className={cn(layerClasses, 'max-w-md gap-5 overflow-y-auto p-6')}>
          <div className="space-y-2">
            <AlertDialog.Title className="text-xl font-semibold wrap-anywhere">{title}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="text-sm text-muted">{description}</div>
            </AlertDialog.Description>
          </div>
          <FormError message={problem} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant={tone === 'danger' ? 'danger' : 'primary'} pending={pending} onClick={confirm}>
              {confirmLabel}
            </Button>
            <AlertDialog.Cancel asChild>
              <Button disabled={pending}>Cancel</Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
