import type { LucideIcon } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { cn } from '@/lib/utils'

export type RadioCardOption<T extends string> = { value: T; label: string; description?: string; icon?: LucideIcon }

type RadioCardsProps<T extends string> = {
  /** Names the group for screen readers. */
  label: string
  value: T
  onValueChange: (value: T) => void
  options: readonly RadioCardOption<T>[]
  disabled?: boolean
  className?: string
}

/** A few choices that are worth showing side by side. Use Select for longer lists. */
export function RadioCards<T extends string>({ label, options, className, onValueChange, ...props }: RadioCardsProps<T>) {
  return (
    <RadioGroup.Root
      aria-label={label}
      className={cn('grid gap-2 sm:auto-cols-fr sm:grid-flow-col', className)}
      onValueChange={(value) => onValueChange(value as T)}
      {...props}
    >
      {options.map(({ value, label: name, description, icon: Icon }) => (
        <RadioGroup.Item
          key={value}
          value={value}
          className="flex min-h-11 items-start gap-2.5 rounded-control border border-control bg-sheet px-3 py-2.5 text-left text-sm hover:bg-sunken disabled:opacity-60 data-[state=checked]:border-ink data-[state=checked]:ring-1 data-[state=checked]:ring-ink"
        >
          {Icon && <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />}
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{name}</span>
            {description && <span className="block text-xs text-muted">{description}</span>}
          </span>
          <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-control">
            <RadioGroup.Indicator className="size-2 rounded-full bg-ink" />
          </span>
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}
