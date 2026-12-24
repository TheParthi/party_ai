import { ApiError } from './api'

/** The shared client speaks to administrators. Visitors get words about their own connection. */
export function reasonOf(error: unknown) {
  if (!(error instanceof ApiError)) return 'Something went wrong in this page. Load it again and try once more.'
  if (error.status === 0) return 'Party could not be reached. Check your internet connection and try again.'
  if (error.code === 'payment_unavailable')
    return 'Razorpay does not answer at the moment. Nothing was charged. Try again in a few minutes.'
  if (error.status >= 500) return 'Party has a problem at the moment. Try again in a few minutes.'
  return error.message
}
