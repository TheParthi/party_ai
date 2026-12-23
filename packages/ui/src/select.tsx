import type { ComponentProps, ReactNode } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Select as Radix } from 'radix-ui'
import { cn } from './lib/utils'
import { controlClasses } from './input'

export type SelectOption<T extends string = string> = {
  value: T
  label: string
  /** One plain sentence about what the choice means. */
  description?: string
  disabled?: boolean
}

// Radix does not allow "" as an item value, so "no choice" travels under this name.
const NONE = '__none'

type SelectProps<T extends string> = {
  value: T | ''
  onValueChange: (value: T | '') => void
  options: readonly SelectOption<T>[]
  /** Shown while nothing is chosen. */
  placeholder?: string
  /** Adds a first item that sets the value back to "", for example "All roles". */
  emptyLabel?: string
  disabled?: boolean
  className?: string
} & Pick<ComponentProps<'button'>, 'id' | 'onBlur' | 'aria-label' | 'aria-describedby' | 'aria-invalid'>

export function Select<T extends string>(props: SelectProps<T>) {
  const { value, onValueChange, options, placeholder, emptyLabel, disabled, className, ...trigger } = props
  const chosen = options.find((option) => option.value === value)
  return (
    <Radix.Root
      value={value || (emptyLabel ? NONE : '')}
      // Radix reports "" when the options change under it; that is not a choice.
      onValueChange={(next) => next && onValueChange(next === NONE ? '' : (next as T))}
      disabled={disabled}
    >
      <Radix.Trigger
        className={cn(
          controlClasses,
          'flex items-center justify-between gap-2 text-left data-placeholder:text-muted [&>span]:truncate',
          className,
        )}
        {...trigger}
      >
        <Radix.Value placeholder={placeholder}>{chosen?.label ?? (value ? value : emptyLabel)}</Radix.Value>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) max-w-[min(22rem,calc(100vw-2rem))] animate-fade-in overflow-hidden rounded-control border bg-sheet shadow-float"
        >
          <Radix.Viewport className="p-1">
            {emptyLabel && <Item value={NONE} label={emptyLabel} />}
            {options.map((option) => (
              <Item key={option.value} {...option} />
            ))}
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}

function Item({ value, label, description, disabled }: SelectOption) {
  return (
    <Radix.Item value={value} disabled={disabled} className={menuItemClasses}>
      <Radix.ItemIndicator className="absolute top-2.5 left-2">
        <Check aria-hidden className="size-4" />
      </Radix.ItemIndicator>
      <Radix.ItemText>{label}</Radix.ItemText>
      {description && <Description>{description}</Description>}
    </Radix.Item>
  )
}

function Description({ children }: { children: ReactNode }) {
  return <span className="block text-xs text-muted">{children}</span>
}

/** Rows of a select, menu or combobox. */
export const menuItemClasses =
  'relative block w-full cursor-default rounded-sm py-2 pr-3 pl-8 text-left text-sm outline-none select-none data-disabled:text-muted data-highlighted:bg-sunken pointer-coarse:py-2.5'
