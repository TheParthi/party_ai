import { cn } from '@quickassist/ui/lib/utils'

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5 text-xl leading-none font-semibold tracking-[-0.01em]', className)}>
      <img src="/favicon.svg" alt="" width={30} height={30} className="size-7.5" />
      Party
    </span>
  )
}
