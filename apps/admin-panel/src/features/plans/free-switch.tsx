import { useState } from 'react'
import { toast } from 'sonner'
import { PRODUCT_NAMES } from '@quickassist/ui/lib/allowance'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { useSaveSettings } from '@/features/settings/api'
import type { Product } from './api'

/** Lifts the limits of a product for everybody. It can cost money, so it asks first. */
export function FreeSwitch({ product, on }: { product: Product; on: boolean }) {
  const [asking, setAsking] = useState(false)
  const save = useSaveSettings()
  const id = `free-${product}`
  const name = PRODUCT_NAMES[product]
  const set = (value: boolean) =>
    save.mutateAsync(product === 'EXTENSION' ? { extension_free_for_all: value } : { desktop_free_for_all: value })

  function turnOff() {
    set(false).then(
      () => toast.success(`The ${name} has limits again`),
      (error: Error) =>
        toast.error('The limits could not be turned on', {
          description: error.message,
        }),
    )
  }

  return (
    <div className="flex max-w-2xl items-start justify-between gap-4 rounded-control bg-sunken px-3.5 py-3 text-sm">
      <label htmlFor={id} className="min-w-0">
        <span className="font-medium">Free for everybody</span>
        <span className="block text-muted">
          {on
            ? 'Everybody uses it without limits. The plans below do not count now.'
            : 'Off: the plans below decide how much people may use.'}
        </span>
      </label>
      <Switch
        id={id}
        checked={on}
        disabled={save.isPending}
        onCheckedChange={(next) => (next ? setAsking(true) : turnOff())}
      />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="default"
        title={`Make the ${name} free for everybody?`}
        description="Nobody has a limit any more, and you pay the providers for every answer. Your budgets under Usage & Billing still stop the spending. The website shows it as free."
        confirmLabel="Make it free"
        onConfirm={async () => {
          await set(true)
          toast.success(`The ${name} is free for everybody`)
        }}
      />
    </div>
  )
}
