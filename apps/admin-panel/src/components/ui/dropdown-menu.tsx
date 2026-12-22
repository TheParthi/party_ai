import type { ComponentProps } from 'react'
import { Check, type LucideIcon } from 'lucide-react'
import { DropdownMenu as Radix } from 'radix-ui'
import { cn } from '@/lib/utils'
import { menuItemClasses } from './select'

export const DropdownMenu = Radix.Root
export const DropdownMenuTrigger = Radix.Trigger
export const DropdownMenuRadioGroup = Radix.RadioGroup

export function DropdownMenuContent({ className, ...props }: ComponentProps<typeof Radix.Content>) {
  return (
    <Radix.Portal>
      <Radix.Content
        sideOffset={6}
        collisionPadding={8}
        className={cn(
          'z-50 min-w-56 animate-fade-in rounded-control border bg-sheet p-1 shadow-float outline-none',
          className,
        )}
        {...props}
      />
    </Radix.Portal>
  )
}

type ItemProps = ComponentProps<typeof Radix.Item> & { icon?: LucideIcon; tone?: 'default' | 'danger' }

export function DropdownMenuItem({ icon: Icon, tone, className, children, asChild, ...props }: ItemProps) {
  return (
    <Radix.Item
      asChild={asChild}
      className={cn(menuItemClasses, !Icon && 'pl-3', tone === 'danger' && 'text-danger', className)}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {Icon && <Icon aria-hidden className="absolute top-2.5 left-2 size-4 pointer-coarse:top-3" />}
          {children}
        </>
      )}
    </Radix.Item>
  )
}

export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Radix.RadioItem>) {
  return (
    <Radix.RadioItem className={cn(menuItemClasses, className)} {...props}>
      <Radix.ItemIndicator className="absolute top-2.5 left-2 pointer-coarse:top-3">
        <Check aria-hidden className="size-4" />
      </Radix.ItemIndicator>
      {children}
    </Radix.RadioItem>
  )
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Radix.Label>) {
  return <Radix.Label className={cn('px-3 pt-2 pb-1 text-xs text-muted', className)} {...props} />
}

export function DropdownMenuSeparator() {
  return <Radix.Separator className="my-1 h-px bg-rule" />
}
