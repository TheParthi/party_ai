import type { ComponentProps, ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Checkbox as Radix } from 'radix-ui'
import { cn } from '@/lib/utils'

type CheckboxProps = Omit<ComponentProps<typeof Radix.Root>, 'onCheckedChange' | 'children'> & {
  onCheckedChange: (checked: boolean) => void
  /** The label. Clicking it ticks the box. */
  children: ReactNode
}

/** A yes or no inside a form that is saved with a button. Use Switch for something that applies at once. */
export function Checkbox({ children, className, onCheckedChange, ...props }: CheckboxProps) {
  return (
    <label className={cn('flex min-h-9 items-center gap-2.5 text-sm pointer-coarse:min-h-11', className)}>
      <Radix.Root
        className="grid size-5 shrink-0 place-items-center rounded-sm border border-control bg-sheet disabled:opacity-60 data-[state=checked]:border-ink data-[state=checked]:bg-ink"
        onCheckedChange={(checked) => onCheckedChange(checked === true)}
        {...props}
      >
        <Radix.Indicator>
          <Check aria-hidden className="size-4 text-sheet" strokeWidth={3} />
        </Radix.Indicator>
      </Radix.Root>
      {children}
    </label>
  )
}
