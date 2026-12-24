import { cn } from '@quickassist/ui/lib/utils'

type KeysProps = {
  /** As the apps write them: "Alt+A", "Ctrl+Shift+2". */
  keys: string
  /** Held down. */
  down?: boolean
  className?: string
}

/** Key caps. Their size follows the text around them. */
export function Keys({ keys, down, className }: KeysProps) {
  return (
    <kbd aria-label={keys} className={cn('keys', className)} data-down={down || undefined}>
      {keys.split('+').map((key) => (
        <span key={key} aria-hidden>
          {key}
        </span>
      ))}
    </kbd>
  )
}
