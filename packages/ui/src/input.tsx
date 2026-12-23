import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Eye, EyeOff, Search, X } from 'lucide-react'
import { cn } from './lib/utils'

/** The outline shared by every single-line control. */
export const controlClasses =
  'h-10 w-full min-w-0 rounded-control border border-control bg-sheet px-3 text-base text-ink placeholder:text-muted focus-visible:outline-offset-0 disabled:cursor-not-allowed disabled:border-rule disabled:bg-sunken disabled:text-muted aria-invalid:border-danger aria-invalid:outline-danger sm:text-sm pointer-coarse:h-11'

type InputProps = Omit<ComponentProps<'input'>, 'prefix'> & {
  /** A unit before the value, such as ₹. */
  prefix?: ReactNode
  /** A unit after the value, such as days or %. */
  suffix?: ReactNode
}

export function Input({ className, prefix, suffix, ...props }: InputProps) {
  if (!prefix && !suffix) return <input className={cn(controlClasses, className)} {...props} />
  return (
    <div
      className={cn(
        controlClasses,
        'flex items-center gap-2 has-focus-visible:outline-2 has-focus-visible:outline-ink has-disabled:border-rule has-disabled:bg-sunken has-aria-invalid:border-danger has-aria-invalid:outline-danger',
        className,
      )}
    >
      {prefix && <span className="text-muted">{prefix}</span>}
      <input className="h-full w-full min-w-0 bg-transparent outline-none placeholder:text-muted" {...props} />
      {suffix && <span className="text-muted">{suffix}</span>}
    </div>
  )
}

type PasswordInputProps = Omit<ComponentProps<'input'>, 'type' | 'prefix'> & {
  /** What the button beside it shows and hides. */
  what?: string
}

export function PasswordInput({ className, what = 'password', ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="relative">
      <input
        type={visible ? 'text' : 'password'}
        className={cn(controlClasses, 'pr-11', className)}
        spellCheck={false}
        autoCapitalize="none"
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible(!visible)}
        aria-label={`${visible ? 'Hide' : 'Show'} ${what}`}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-control text-muted hover:text-ink focus-visible:-outline-offset-2"
      >
        <Icon aria-hidden className="size-4" />
      </button>
    </div>
  )
}

const TYPING_PAUSE_MS = 300

type SearchInputProps = {
  label: string
  value: string
  placeholder?: string
  /** Called after typing stops, and at once when the field is cleared or Enter is pressed. */
  onSearch: (value: string) => void
  className?: string
}

export function SearchInput({ label, value, placeholder, onSearch, className }: SearchInputProps) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)
  const [sent, setSent] = useState(value)
  // The value changed from outside, for example by "Clear filters" or the Back button.
  if (value !== seen) {
    setSeen(value)
    if (value !== sent) {
      setSent(value)
      setDraft(value)
    }
  }

  // Leaving the page must not add a search to the next one.
  useEffect(() => () => clearTimeout(timer.current), [])

  function commit(next: string) {
    clearTimeout(timer.current)
    if (next.trim() === value) return
    setSent(next.trim())
    onSearch(next.trim())
  }

  return (
    <div className={cn('relative', className)}>
      <Search aria-hidden className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted" />
      <input
        type="text"
        role="searchbox"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        maxLength={120}
        className={cn(controlClasses, 'px-9')}
        onChange={(event) => {
          const next = event.target.value
          setDraft(next)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => commit(next), TYPING_PAUSE_MS)
        }}
        onKeyDown={(event) => event.key === 'Enter' && commit(draft)}
      />
      {draft && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setDraft('')
            commit('')
          }}
          className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-control text-muted hover:text-ink focus-visible:-outline-offset-2"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  )
}
