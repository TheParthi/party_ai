import { ApiError } from '@/lib/api'
import { GoogleLink } from '../auth/google'

/** Where an account has no password, a fresh sign-in stands in for it. */
export const isTooLate = (error: unknown) => error instanceof ApiError && error.code === 'sign_in_again'

export const SignInAgain = ({ what }: { what: string }) => (
  <div role="alert" className="max-w-md space-y-4">
    <p>To {what}, first sign in with Google once more. It shows that this is still you.</p>
    <GoogleLink next="/account/settings" />
  </div>
)
