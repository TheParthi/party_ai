import { z } from 'zod'

/** The same limits as the backend, so most mistakes are caught before sending. */
export const nameSchema = z.string().trim().min(1, 'Enter a name.').max(120, 'Use at most 120 characters.')

export const newPasswordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Use at most 128 characters.')
