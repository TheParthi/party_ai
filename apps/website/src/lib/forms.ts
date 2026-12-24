import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'
import { formatWait } from '@quickassist/ui/lib/format'
import { showServerErrors } from '@quickassist/ui/lib/forms'
import { ApiError } from './api'
import { reasonOf } from './reason'

/** Show a failed save in the form, in words for visitors. `codes` sends an error code to a field. */
export function showProblems<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError' | 'getValues'>,
  error: unknown,
  codes: Partial<Record<string, Path<T>>> = {},
) {
  if (error instanceof ApiError && error.status === 429 && error.retryAfter) {
    form.setError('root', {
      message: `That was too often in a short time. Try again in ${formatWait(error.retryAfter)}.`,
    })
  } else if (error instanceof ApiError && error.isTemporary) {
    form.setError('root', { message: reasonOf(error) })
  } else {
    showServerErrors(form, error, codes)
  }
}
