import { ErrorState } from '@quickassist/ui/states'
import { reasonOf } from '@/lib/reason'

type ProblemProps = {
  /** What could not be shown, such as "The prices could not be loaded". */
  title: string
  error: unknown
  onRetry: () => void
  retrying?: boolean
  className?: string
}

/** Something that could not be loaded, in visitors' words: no request numbers and nothing about the server. */
export function Problem({ error, ...rest }: ProblemProps) {
  return <ErrorState {...rest} message={reasonOf(error)} error={null} />
}
