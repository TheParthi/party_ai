import type { ComponentProps } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import { Slot } from 'radix-ui'
import { cn } from './lib/utils'

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control text-sm font-semibold whitespace-nowrap transition-colors select-none disabled:cursor-not-allowed [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one main action of a view. */
        primary:
          'bg-signal text-signal-ink hover:bg-signal-hover active:bg-signal disabled:bg-sunken disabled:text-muted',
        secondary:
          'border border-control bg-sheet text-ink hover:bg-sunken active:bg-rule disabled:border-rule disabled:bg-sheet disabled:text-muted',
        ghost: 'text-ink hover:bg-sunken active:bg-rule disabled:text-muted disabled:hover:bg-transparent',
        /** Confirms something that is hard to undo. */
        danger:
          'bg-danger text-danger-ink hover:bg-danger-hover active:bg-danger disabled:bg-sunken disabled:text-muted',
        /** Opens the confirmation for such an action. */
        'danger-outline':
          'border border-control bg-sheet text-danger hover:bg-sunken active:bg-rule disabled:border-rule disabled:text-muted',
      },
      size: {
        md: 'h-10 px-4 pointer-coarse:h-11',
        sm: 'h-8 px-3 pointer-coarse:h-11',
        icon: 'size-10 pointer-coarse:size-11',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
)

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Style the child element (a link) as this button. */
    asChild?: boolean
    /** Work is running: shows a spinner and blocks a second click. */
    pending?: boolean
  }

export function Button({ className, variant, size, asChild, pending, disabled, children, ...props }: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className)
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button type="button" className={classes} disabled={disabled || pending} aria-busy={pending || undefined} {...props}>
      {pending && <LoaderCircle aria-hidden className="animate-spin" />}
      {children}
    </button>
  )
}
