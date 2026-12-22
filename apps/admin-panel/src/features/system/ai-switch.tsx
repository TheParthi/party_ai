import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { StatusBadge } from '@/components/ui/status-badge'
import { useSwitchAi } from './api'

/** The kill switch. Turning off asks first; turning on is one click. */
export function AiSwitch({ on }: { on: boolean }) {
  const [asking, setAsking] = useState(false)
  const change = useSwitchAi()
  return (
    <div className="flex max-w-2xl flex-wrap items-center justify-between gap-4">
      <div className="space-y-1 text-sm">
        {on ? (
          <StatusBadge tone="success">AI requests are on</StatusBadge>
        ) : (
          <StatusBadge tone="danger">AI requests are off</StatusBadge>
        )}
        <p className="text-muted">{on ? 'Users can ask questions.' : 'Every question is refused, and nothing is spent.'}</p>
      </div>
      {on ? (
        <Button variant="danger-outline" onClick={() => setAsking(true)}>
          Turn AI off
        </Button>
      ) : (
        <Button
          variant="primary"
          pending={change.isPending}
          onClick={() =>
            change.mutate(true, {
              onSuccess: () => toast.success('AI requests are on'),
              onError: (error) => toast.error('AI could not be turned on', { description: error.message }),
            })
          }
        >
          Turn AI on
        </Button>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Turn off all AI requests?"
        description="Every new question is refused at once, for everyone. Answers that are being written finish. You can turn it on again here."
        confirmLabel="Turn AI off"
        onConfirm={async () => {
          await change.mutateAsync(false)
          toast.success('AI requests are off')
        }}
      />
    </div>
  )
}
