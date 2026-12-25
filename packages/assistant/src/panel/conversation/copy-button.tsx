import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { platform } from '@platform'
import { Button } from '@ui/button'

/** Shows a tick for a moment. `text` is read when the button is pressed. */
export function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [copied])
  const Icon = copied ? Check : Copy
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 focus-visible:-outline-offset-2"
      aria-label={copied ? 'Copied' : label}
      title={label}
      onClick={() =>
        navigator.clipboard.writeText(text()).then(
          () => setCopied(true),
          () => toast.error(platform.words.copyFailed),
        )
      }
    >
      <Icon aria-hidden />
      <span role="status" className="sr-only">
        {copied && 'Copied'}
      </span>
    </Button>
  )
}
