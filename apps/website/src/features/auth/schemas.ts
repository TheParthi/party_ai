import { z } from 'zod'

/** The same limits as the backend, so most mistakes are caught before sending. */
export const PASSWORD_MIN = 12

export const nameSchema = z.string().trim().min(1, 'Enter your name.').max(120, 'Use at most 120 characters.')
export const emailSchema = z.email('Enter your email address, such as name@example.com.')
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(128, 'Use at most 128 characters.')

/** Counts along while somebody types a new password. */
export function passwordHint(password: string) {
  const missing = PASSWORD_MIN - password.length
  if (password.length === 0) return `At least ${PASSWORD_MIN} characters. A few words are easy to remember.`
  if (missing > 0) return `${missing} more ${missing === 1 ? 'character' : 'characters'}.`
  return 'Long enough.'
}
