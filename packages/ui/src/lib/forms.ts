import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'
import { config } from 'zod'
import { ApiError } from './http'

// Zod would otherwise try to compile code from text, which the production content policy blocks and reports.
config({ jitless: true })

/**
 * Show a failed save in the form. Problems with known fields go beside the field; everything else
 * becomes `errors.root`, which <FormError form={form} /> displays.
 * `codes` sends an error code to a field, for example { email_in_use: 'email' }.
 */
export function showServerErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError' | 'getValues'>,
  error: unknown,
  codes: Partial<Record<string, Path<T>>> = {},
) {
  if (!(error instanceof ApiError)) {
    form.setError('root', {
      message: 'Something went wrong in this page. Reload it and try again.',
    })
    return
  }
  const codeField = codes[error.code]
  if (codeField) {
    form.setError(codeField, { message: error.message }, { shouldFocus: true })
    return
  }
  const known = new Set(Object.keys(form.getValues()))
  const [ours, others] = [
    error.fields.filter((problem) => known.has(problem.field)),
    error.fields.filter((problem) => !known.has(problem.field)),
  ]
  ours.forEach((problem, index) =>
    form.setError(problem.field as Path<T>, { message: readable(problem.message) }, { shouldFocus: index === 0 }),
  )
  if (ours.length > 0 && others.length === 0) return
  const rest = others.map((problem) => `${problem.field}: ${readable(problem.message)}`).join(' ')
  // Only useful when someone has to look in the server logs.
  const reference = error.status >= 500 && error.requestId ? ` Request ID: ${error.requestId}` : ''
  form.setError('root', {
    message: [error.message, rest].filter(Boolean).join(' ') + reference,
  })
}

function readable(message: string) {
  const text = message.replace(/^Value error, /, '').replace(/^String should/, 'This should')
  return /[.!?]$/.test(text) ? text : `${text}.`
}
