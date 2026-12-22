import type { ComponentProps } from 'react'
import { Switch as Radix } from 'radix-ui'
import { cn } from '@/lib/utils'

/** On or off, applied at once. Give it an id used by a label, or an aria-label. */
export function Switch({ className, ...props }: ComponentProps<typeof Radix.Root>) {
  return (
    <Radix.Root
      className={cn(
        'group relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-control bg-sunken transition-colors before:absolute before:-inset-2.5 disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:border-ink data-[state=checked]:bg-ink',
        className,
      )}
      {...props}
    >
      <Radix.Thumb className="block size-4 translate-x-1 rounded-full bg-control transition-transform data-[state=checked]:translate-x-5.5 data-[state=checked]:bg-signal dark:data-[state=checked]:bg-sheet" />
    </Radix.Root>
  )
}
