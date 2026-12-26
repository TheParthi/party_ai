/** The button as Google wants it to look: its own colours and its unchanged sign, in light and in dark. */
import type { ComponentProps } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Slot } from 'radix-ui'
import { cn } from './lib/utils'

const LOOK =
  'inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-control border border-[#747775] bg-[#ffffff] px-3 text-base font-medium text-[#1f1f1f] transition-colors select-none hover:bg-[#f2f2f2] active:bg-[#e8e8e8] disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#242426] dark:active:bg-[#2e2e30]'

type GoogleButtonProps = ComponentProps<'button'> & { pending?: boolean; asChild?: boolean }

/** With `asChild` the child is a link, which must contain `GoogleLabel`. */
export function GoogleButton({ className, pending, disabled, asChild, children, ...props }: GoogleButtonProps) {
  if (asChild) {
    return (
      <Slot.Root className={cn(LOOK, className)} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button
      type="button"
      className={cn(LOOK, className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : <GoogleSign />}
      Continue with Google
    </button>
  )
}

export const GoogleLabel = () => (
  <>
    <GoogleSign />
    Continue with Google
  </>
)

const GoogleSign = () => (
  <svg aria-hidden viewBox="0 0 48 48" className="size-5 shrink-0">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
)
