import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { controlClasses } from './input'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={4} className={cn(controlClasses, 'h-auto py-2 pointer-coarse:h-auto', className)} {...props} />
}
