import { cn } from '@/lib/utils'

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5 text-lg font-semibold', className)}>
      <img src="/favicon.svg" alt="" className="size-7" />
      QuickAssist AI
    </span>
  )
}
